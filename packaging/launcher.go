// Build from the repository root with packaging/build.py.
package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

//go:embed app.zip
var application []byte

//go:embed runtimes.json
var manifest []byte

type dependency struct{ URL, SHA, Kind string }

func extract(file *zip.File, target string) error {
	in, err := file.Open()
	if err != nil {
		return err
	}
	defer in.Close()
	if err = os.MkdirAll(filepath.Dir(target), 0755); err != nil {
		return err
	}
	out, err := os.OpenFile(target, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0755)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	closeErr := out.Close()
	if err != nil {
		return err
	}
	return closeErr
}
func unpack(z *zip.Reader, root, kind string) error {
	for _, f := range z.File {
		if f.FileInfo().IsDir() {
			continue
		}
		name := filepath.FromSlash(f.Name)
		if !filepath.IsLocal(name) {
			return fmt.Errorf("invalid archive path")
		}
		switch kind {
		case "node":
			if filepath.Base(name) != "node.exe" && filepath.Base(name) != "LICENSE" {
				continue
			}
			name = filepath.Join("node", filepath.Base(name))
		case "ffmpeg":
			if strings.HasPrefix(f.Name, "imageio_ffmpeg/binaries/ffmpeg-") {
				name = "ffmpeg"
				if runtime.GOOS == "windows" {
					name += ".exe"
				}
			} else if strings.Contains(strings.ToLower(f.Name), "license") {
				name = filepath.Join("licenses", name)
			} else {
				continue
			}
		case "lib":
			name = filepath.Join("lib", name)
		}
		if err := extract(f, filepath.Join(root, name)); err != nil {
			return err
		}
	}
	return nil
}
func install(d dependency, root string) error {
	file := filepath.Join(root, d.SHA)
	client := http.Client{Timeout: 20 * time.Minute}
	resp, err := client.Get(d.URL)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("%s returned %s", d.URL, resp.Status)
	}
	out, err := os.Create(file)
	if err != nil {
		return err
	}
	hash := sha256.New()
	_, err = io.Copy(io.MultiWriter(out, hash), resp.Body)
	closeErr := out.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if fmt.Sprintf("%x", hash.Sum(nil)) != d.SHA {
		return fmt.Errorf("%s checksum mismatch", d.Kind)
	}
	defer os.Remove(file)
	if strings.HasSuffix(d.URL, ".tar.gz") {
		dest := root
		args := []string{"-xzf", file}
		if d.Kind == "node" {
			dest = filepath.Join(root, "node")
			if err = os.MkdirAll(dest, 0755); err != nil {
				return err
			}
			args = append(args, "--strip-components", "1")
		}
		cmd := exec.Command("tar", args...)
		cmd.Dir = dest
		if msg, err := cmd.CombinedOutput(); err != nil {
			return fmt.Errorf("extracting %s: %v %s", d.Kind, err, msg)
		}
		return nil
	}
	z, err := zip.OpenReader(file)
	if err != nil {
		return err
	}
	defer z.Close()
	return unpack(&z.Reader, root, d.Kind)
}
func binaries(root string) (string, string, string) {
	if runtime.GOOS == "windows" {
		return filepath.Join(root, "node", "node.exe"), filepath.Join(root, "python", "python.exe"), filepath.Join(root, "ffmpeg.exe")
	}
	return filepath.Join(root, "node", "bin", "node"), filepath.Join(root, "python", "bin", "python3"), filepath.Join(root, "ffmpeg")
}
func check(root string) error {
	node, python, ffmpeg := binaries(root)
	for _, cmd := range []*exec.Cmd{exec.Command(node, "--version"), exec.Command(python, "-c", "import yt_dlp_ejs,yt_dlp,mutagen"), exec.Command(ffmpeg, "-version")} {
		cmd.Env = append(os.Environ(), "PYTHONPATH="+filepath.Join(root, "lib"), "PYTHONNOUSERSITE=1")
		if msg, err := cmd.CombinedOutput(); err != nil {
			return fmt.Errorf("%s: %v %s", cmd.Path, err, msg)
		}
	}
	return nil
}
func run() error {
	cache, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	base := filepath.Join(cache, "AlienDJ")
	if err = os.MkdirAll(base, 0700); err != nil {
		return err
	}
	platform := runtime.GOOS + "-" + runtime.GOARCH
	root := filepath.Join(base, fmt.Sprintf("%s-%x", platform, sha256.Sum256(manifest))[:len(platform)+13])
	if _, err = os.Stat(root); os.IsNotExist(err) {
		fmt.Println("First launch: installing Node.js, Python, FFmpeg and music tools. Keep this window open.")
		if runtime.GOOS == "darwin" {
			exec.Command("osascript", "-e", `display notification "Installing audio tools. Your browser will open when ready." with title "AlienDJ"`).Run()
		}
		var packages map[string][]dependency
		if err = json.Unmarshal(manifest, &packages); err != nil {
			return err
		}
		stage, err := os.MkdirTemp(base, "runtime-")
		if err != nil {
			return err
		}
		defer os.RemoveAll(stage)
		done := make(chan error, len(packages[platform]))
		for _, dep := range packages[platform] {
			go func() { done <- install(dep, stage) }()
		}
		var first error
		for range packages[platform] {
			if e := <-done; e != nil && first == nil {
				first = e
			}
		}
		if first != nil {
			return first
		}
		if err = check(stage); err != nil {
			return err
		}
		if err = os.Rename(stage, root); err != nil {
			return err
		}
	}
	app := filepath.Join(base, fmt.Sprintf("app-%.16x", sha256.Sum256(application)))
	if _, err = os.Stat(app); os.IsNotExist(err) {
		stage, err := os.MkdirTemp(base, "app-")
		if err != nil {
			return err
		}
		defer os.RemoveAll(stage)
		z, err := zip.NewReader(bytes.NewReader(application), int64(len(application)))
		if err != nil {
			return err
		}
		if err = unpack(z, stage, "app"); err != nil {
			return err
		}
		if err = os.Rename(stage, app); err != nil {
			return err
		}
	}
	if len(os.Args) > 1 && os.Args[1] == "--check" {
		return check(root)
	}
	node, python, ffmpeg := binaries(root)
	args := []string{"server.js"}
	if len(os.Args) < 2 || os.Args[1] != "--no-open" {
		args = append(args, "--open")
	}
	cmd := exec.Command(node, args...)
	cmd.Dir = app
	cmd.Env = append(os.Environ(), "PYTHONPATH="+filepath.Join(root, "lib"), "ALIENDJ_PYTHON="+python, "ALIENDJ_FFMPEG="+ffmpeg)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if runtime.GOOS == "darwin" && len(os.Args) == 1 {
		if err := cmd.Start(); err != nil {
			return err
		}
		finished := make(chan error, 1)
		go func() { finished <- cmd.Wait() }()
		select {
		case err := <-finished:
			return err
		case <-time.After(2 * time.Second):
		}
		dialog := exec.Command("osascript", "-e", `display dialog "AlienDJ is running. Keep this window open during the party." buttons {"Stop server"} default button 1 with title "AlienDJ"`)
		if err := dialog.Start(); err != nil {
			return <-finished
		}
		closed := make(chan error, 1)
		go func() { closed <- dialog.Wait() }()
		select {
		case err := <-finished:
			dialog.Process.Kill()
			return err
		case <-closed:
			cmd.Process.Signal(os.Interrupt)
			<-finished
			return nil
		}
	}
	return cmd.Run()
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "AlienDJ:", err)
		if runtime.GOOS == "darwin" {
			exec.Command("osascript", "-e", `on run argv
display alert "AlienDJ could not start" message (item 1 of argv)
end run`, err.Error()).Run()
		} else if len(os.Args) == 1 {
			fmt.Println("Press Enter to close.")
			fmt.Scanln()
		}
		os.Exit(1)
	}
}
