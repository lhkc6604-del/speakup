// Package wav implements a minimal RIFF/WAVE header parser used to measure the
// real duration of uploaded PCM recordings (需求 13/T3.2：客户端分段录音从 mp3
// 切到 pcm+44B WAV 头，服务端时长校验必须认 wav，否则 16kHz/16bit/mono≈256kbps
// 的裸流会被 mp3.Estimate48kbps 按 48kbps 估算成 ~5.3 倍时长、too_long 误拒).
package wav

import (
	"encoding/binary"
	"errors"
	"math"
)

var (
	// ErrNotWav is returned when the payload is not a RIFF/WAVE container.
	ErrNotWav = errors.New("wav: not a RIFF/WAVE payload")
	// ErrBadHeader is returned when the fmt chunk is missing or malformed.
	ErrBadHeader = errors.New("wav: malformed fmt chunk")
)

// IsWav reports whether buf starts with a RIFF/WAVE magic ("RIFF"...."WAVE").
// Size field is NOT validated: writers may stream without knowing the total.
func IsWav(buf []byte) bool {
	return len(buf) >= 12 &&
		string(buf[0:4]) == "RIFF" &&
		string(buf[8:12]) == "WAVE"
}

// Info carries the fields needed to compute duration from a PCM wav.
type Info struct {
	ByteRate uint32 // fmt chunk avgBytesPerSec
	DataSize uint32 // data chunk payload size (bytes)
}

// Parse walks the chunk list after the 12-byte RIFF/WAVE prologue and returns
// byteRate (from fmt) plus data size (from data). PCM only: audioFormat must
// be 1 (integer PCM); non-PCM containers (float/ALAW/extensible) are rejected
// because we never encode them on the client.
func Parse(buf []byte) (Info, error) {
	if !IsWav(buf) {
		return Info{}, ErrNotWav
	}
	pos := 12
	var info Info
	var haveFmt, haveData bool
	for pos+8 <= len(buf) {
		id := string(buf[pos : pos+4])
		size := binary.LittleEndian.Uint32(buf[pos+4 : pos+8])
		body := pos + 8
		if int64(body)+int64(size) > int64(len(buf)) {
			// Truncated tail: tolerate for data (streaming write), not for fmt.
			if id == "data" && haveFmt {
				info.DataSize = uint32(len(buf) - body)
				haveData = true
			}
			break
		}
		switch id {
		case "fmt ":
			if size < 16 {
				return Info{}, ErrBadHeader
			}
			format := binary.LittleEndian.Uint16(buf[body : body+2])
			if format != 1 { // 1 = linear PCM
				return Info{}, ErrBadHeader
			}
			info.ByteRate = binary.LittleEndian.Uint32(buf[body+8 : body+12])
			haveFmt = true
		case "data":
			info.DataSize = size
			haveData = true
		}
		pos = body + int(size)
		if size%2 == 1 {
			pos++ // chunks are word-aligned
		}
	}
	if !haveFmt || !haveData || info.ByteRate == 0 {
		return Info{}, ErrBadHeader
	}
	return info, nil
}

// Seconds converts a wav payload into duration in seconds.
func Seconds(buf []byte) (float64, error) {
	info, err := Parse(buf)
	if err != nil {
		return 0, err
	}
	if info.DataSize == 0 {
		return 0, ErrBadHeader
	}
	// byteRate 合理区间闸（对抗审查 P2-2）：头可被伪造（byteRate=1 → 天文数字时长）。
	// 本项目客户端恒为 16kHz/16bit/mono（byteRate=32000）；超出 [8000, 2,000,000] 的
	// 头不可信，交给上层走估算/拒收，不落库荒谬值。
	if info.ByteRate < 8000 || info.ByteRate > 2_000_000 {
		return 0, ErrBadHeader
	}
	return float64(info.DataSize) / float64(info.ByteRate), nil
}

// Clamp mirrors mp3.Clamp: guards against absurd values before they hit the DB.
func Clamp(sec float64) float64 {
	if math.IsNaN(sec) || math.IsInf(sec, 0) || sec < 0 {
		return 0
	}
	if sec > 600 {
		return 600
	}
	return sec
}
