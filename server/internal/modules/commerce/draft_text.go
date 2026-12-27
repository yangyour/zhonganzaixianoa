package commerce

import "zhonganoa-server/internal/docparse"

func draftText(ext string, data []byte) (string, error) {
	doc, err := docparse.ExtractText("draft"+ext, data)
	if err != nil {
		return "", badRequest(err.Error())
	}
	return doc.FullText, nil
}
