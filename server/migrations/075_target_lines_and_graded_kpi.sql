CREATE TABLE IF NOT EXISTS tgt_custom_lines (
 id text PRIMARY KEY, tenant_id text NOT NULL, org_mode text NOT NULL, code text NOT NULL,
 name text NOT NULL, unit text NOT NULL, sort_order integer NOT NULL, enabled boolean NOT NULL,
 UNIQUE (tenant_id,org_mode,code), UNIQUE(tenant_id,org_mode,name),
 UNIQUE (tenant_id,org_mode,id)
);
CREATE TABLE IF NOT EXISTS tgt_custom_values (
 tenant_id text NOT NULL, org_mode text NOT NULL, year integer NOT NULL, owner_id text NOT NULL,
 line_id text NOT NULL, amount numeric(18,4) NOT NULL CHECK(amount>=0),
 PRIMARY KEY(tenant_id,org_mode,year,owner_id,line_id),
 FOREIGN KEY (tenant_id,org_mode,line_id) REFERENCES tgt_custom_lines(tenant_id,org_mode,id)
);
CREATE TABLE IF NOT EXISTS kpi_graded_metrics (
 id text PRIMARY KEY, tenant_id text NOT NULL, org_mode text NOT NULL, code text NOT NULL,
 name text NOT NULL, category text NOT NULL, post_category text NOT NULL, applicable_grades jsonb NOT NULL,
 unit text NOT NULL, default_weight numeric NOT NULL, formula_desc text NOT NULL, source_type text NOT NULL,
 is_custom boolean NOT NULL, enabled boolean NOT NULL, UNIQUE(tenant_id,org_mode,code)
);
CREATE TABLE IF NOT EXISTS kpi_graded_evaluations (
 id text PRIMARY KEY, tenant_id text NOT NULL, org_mode text NOT NULL, emp_id text NOT NULL,
 emp_name text NOT NULL, dept_name text NOT NULL, post_category text NOT NULL, grade_level text NOT NULL,
 period_type text NOT NULL, period_value text NOT NULL, score numeric NOT NULL, status text NOT NULL,
 supervisor_name text NOT NULL, approver_name text NOT NULL, deadline_date text NOT NULL, items jsonb NOT NULL,
 UNIQUE(tenant_id,org_mode,emp_id,post_category,period_type,period_value)
);
