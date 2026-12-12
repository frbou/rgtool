package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const lockFileName = ".rg.lock"

type lockInfo struct {
	PID  int    `json:"pid"`
	Port int    `json:"port"`
	Host string `json:"host"`
	Date string `json:"date"`
}

// existingInstance renvoie l'URL d'une instance déjà lancée sur ce dossier de
// données, si elle répond encore. Un verrou orphelin (appli plantée, clé
// retirée) est simplement ignoré.
func existingInstance(root string) (string, bool) {
	b, err := os.ReadFile(filepath.Join(root, lockFileName))
	if err != nil {
		return "", false
	}
	var li lockInfo
	if json.Unmarshal(b, &li) != nil || li.Port == 0 {
		return "", false
	}
	url := fmt.Sprintf("http://127.0.0.1:%d", li.Port)
	c := http.Client{Timeout: 800 * time.Millisecond}
	resp, err := c.Get(url + "/api/sante")
	if err != nil {
		return "", false
	}
	resp.Body.Close()
	if resp.StatusCode != 200 || resp.Header.Get("X-RG-Data") != root {
		return "", false
	}
	return url, true
}

func writeLock(root string, port int) error {
	host, _ := os.Hostname()
	b, _ := json.Marshal(lockInfo{os.Getpid(), port, host, time.Now().Format(time.RFC3339)})
	return writeAtomic(filepath.Join(root, lockFileName), b)
}

func removeLock(root string) { os.Remove(filepath.Join(root, lockFileName)) }
