package database

import (
	"context"
	"database/sql/driver"
	"io"

	"github.com/jackc/pgx/v5/stdlib"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"zhonganoa-server/internal/shared"
)

type tenantKey struct{}

func WithTenant(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, tenantKey{}, shared.TenantID(id))
}

func ContextTenant(ctx context.Context) string {
	id, _ := ctx.Value(tenantKey{}).(string)
	return shared.TenantID(id)
}

func TenantScope(id string) func(*gorm.DB) *gorm.DB {
	return func(db *gorm.DB) *gorm.DB {
		return db.Where(clause.Eq{Column: clause.Column{Table: clause.CurrentTable, Name: "tenant_id"}, Value: shared.TenantID(id)})
	}
}

func WithTenantTx(ctx context.Context, db *gorm.DB, id string, fn func(*gorm.DB) error) error {
	id = shared.TenantID(id)
	_, nested := db.Statement.ConnPool.(gorm.TxCommitter)
	return db.WithContext(WithTenant(ctx, id)).Transaction(func(tx *gorm.DB) error {
		if tx.Dialector.Name() != "postgres" {
			return fn(tx)
		}
		var previous string
		if nested {
			if err := tx.Raw("SELECT coalesce(current_setting('app.current_tenant_id',true),'')").Row().Scan(&previous); err != nil {
				return err
			}
		}
		if err := tx.Exec("SELECT set_config('app.current_tenant_id', ?, true)", id).Error; err != nil {
			return err
		}
		if err := fn(tx); err != nil {
			return err
		}
		if nested {
			return tx.Exec("SELECT set_config('app.current_tenant_id', ?, true)", previous).Error
		}
		return nil
	})
}

// 部分旧模块使用 Raw、子查询或直接开启事务。统一在 pgx 连接上绑定请求租户，
// 单条语句也使用短事务，读取完毕即释放，不跨外部 API 调用持锁。
type tenantConnector struct{ driver.Connector }

func (c tenantConnector) Connect(ctx context.Context) (driver.Conn, error) {
	conn, err := c.Connector.Connect(ctx)
	if err != nil {
		return nil, err
	}
	return &tenantConn{conn.(*stdlib.Conn)}, nil
}

type tenantConn struct{ *stdlib.Conn }

func (c *tenantConn) BeginTx(ctx context.Context, opts driver.TxOptions) (driver.Tx, error) {
	tx, err := c.Conn.BeginTx(ctx, opts)
	if err != nil {
		return nil, err
	}
	mode, id := shared.ContextOrgMode(ctx), ContextTenant(ctx)
	if mode != "" {
		if _, err = c.Conn.Conn().Exec(ctx, "SELECT set_config('app.current_tenant_id', $1, true), set_config('app.current_org_mode', $2, true)", id, mode); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	} else if id != "default" {
		if _, err = c.Conn.Conn().Exec(ctx, "SELECT set_config('app.current_tenant_id', $1, true)", id); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}
	return tx, nil
}
func (c *tenantConn) standalone(ctx context.Context) bool {
	return (ContextTenant(ctx) != "default" || shared.ContextOrgMode(ctx) != "") && c.Conn.Conn().PgConn().TxStatus() == 'I'
}
func (c *tenantConn) ExecContext(ctx context.Context, q string, args []driver.NamedValue) (driver.Result, error) {
	if !c.standalone(ctx) {
		return c.Conn.ExecContext(ctx, q, args)
	}
	tx, err := c.BeginTx(ctx, driver.TxOptions{})
	if err != nil {
		return nil, err
	}
	res, err := c.Conn.ExecContext(ctx, q, args)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	return res, tx.Commit()
}
func (c *tenantConn) QueryContext(ctx context.Context, q string, args []driver.NamedValue) (driver.Rows, error) {
	if !c.standalone(ctx) {
		return c.Conn.QueryContext(ctx, q, args)
	}
	tx, err := c.BeginTx(ctx, driver.TxOptions{})
	if err != nil {
		return nil, err
	}
	rows, err := c.Conn.QueryContext(ctx, q, args)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	return &tenantRows{Rows: rows.(*stdlib.Rows), tx: tx}, nil
}

type tenantRows struct {
	*stdlib.Rows
	tx     driver.Tx
	failed bool
}

func (r *tenantRows) Next(dest []driver.Value) error {
	err := r.Rows.Next(dest)
	if err != nil && err != io.EOF {
		r.failed = true
	}
	return err
}
func (r *tenantRows) Close() error {
	err := r.Rows.Close()
	if err != nil || r.failed {
		_ = r.tx.Rollback()
		return err
	}
	return r.tx.Commit()
}
