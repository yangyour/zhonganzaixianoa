package commerce

import "zhonganoa-server/internal/docparse"

func draftText(ext string, data []byte) (string, error) {
	text, err := docparse.ReviewText("draft"+ext, data)
	if err != nil {
		return "", badRequest(err.Error())
	}
	return text, nil
}
