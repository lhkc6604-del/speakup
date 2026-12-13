package wav

import (
	"encoding/binary"
	"math"
	"testing"
)

// buildWav assembles a standard 44-byte-header PCM wav with n samples.
func buildWav(t *testing.T, sampleRate uint32, bits uint16, channels uint16, samples int) []byte {
	t.Helper()
	bytesPerSample := int(bits) / 8
	blockAlign := int(channels) * bytesPerSample
	byteRate := int(sampleRate) * blockAlign
	dataSize := samples * bytesPerSample
	buf := make([]byte, 44+dataSize)
	copy(buf[0:4], "RIFF")
	binary.LittleEndian.PutUint32(buf[4:8], uint32(36+dataSize))
	copy(buf[8:12], "WAVE")
	copy(buf[12:16], "fmt ")
	binary.LittleEndian.PutUint32(buf[16:20], 16)
	binary.LittleEndian.PutUint16(buf[20:22], 1) // PCM
	binary.LittleEndian.PutUint16(buf[22:24], channels)
	binary.LittleEndian.PutUint32(buf[24:28], sampleRate)
	binary.LittleEndian.PutUint32(buf[28:32], uint32(byteRate))
	binary.LittleEndian.PutUint16(buf[32:34], uint16(blockAlign))
	binary.LittleEndian.PutUint16(buf[34:36], bits)
	copy(buf[36:40], "data")
	binary.LittleEndian.PutUint32(buf[40:44], uint32(dataSize))
	return buf
}

func TestSecondsStandardHeader(t *testing.T) {
	// 客户端真实参数：16kHz/16bit/mono = 32000 B/s
	// 60 秒段 = 1,920,000 字节 data
	buf := buildWav(t, 16000, 16, 1, 16000*60)
	sec, err := Seconds(buf)
	if err != nil {
		t.Fatalf("Seconds: %v", err)
	}
	if math.Abs(sec-60) > 0.01 {
		t.Fatalf("want 60s, got %.4f", sec)
	}
}

func TestSecondsOneSecond(t *testing.T) {
	buf := buildWav(t, 16000, 16, 1, 16000)
	sec, err := Seconds(buf)
	if err != nil {
		t.Fatalf("Seconds: %v", err)
	}
	if math.Abs(sec-1) > 0.01 {
		t.Fatalf("want 1s, got %.4f", sec)
	}
}

func TestSecondsTruncatedDataChunk(t *testing.T) {
	// 流式写盘被截断：data size 声称 60s，实际只落了一半 —— 按实际字节算
	buf := buildWav(t, 16000, 16, 1, 16000*60)
	binary.LittleEndian.PutUint32(buf[40:44], 1920000) // claim 60s
	buf = buf[:44+960000]                              // actual 30s
	sec, err := Seconds(buf)
	if err != nil {
		t.Fatalf("Seconds: %v", err)
	}
	if math.Abs(sec-30) > 0.01 {
		t.Fatalf("want 30s (by actual bytes), got %.4f", sec)
	}
}

func TestSecondsWithExtraChunk(t *testing.T) {
	// LIST/INFO 元数据块插在 fmt 与 data 之间（某些写头库会加）：必须跳过而不是误读
	buf := buildWav(t, 16000, 16, 1, 16000*2)
	extra := []byte("LIST\x0a\x00\x00\x00INFOabcd\x00\x00")
	out := append([]byte{}, buf[:36]...)
	out = append(out, extra...)
	out = append(out, buf[36:]...)
	sec, err := Seconds(out)
	if err != nil {
		t.Fatalf("Seconds: %v", err)
	}
	if math.Abs(sec-2) > 0.01 {
		t.Fatalf("want 2s, got %.4f", sec)
	}
}

func TestRejects(t *testing.T) {
	cases := []struct {
		name string
		buf  []byte
	}{
		{"empty", nil},
		{"mp3-frame", []byte{0xFF, 0xFB, 0x90, 0x00, 0x00}},
		{"riff-not-wave", func() []byte { b := buildWav(t, 16000, 16, 1, 160); copy(b[8:12], "RIFX"); return b }()},
		{"non-pcm-format", func() []byte {
			b := buildWav(t, 16000, 16, 1, 160)
			binary.LittleEndian.PutUint16(b[20:22], 6) // a-law
			return b
		}()},
		{"no-data-chunk", func() []byte { b := buildWav(t, 16000, 16, 1, 160); copy(b[36:40], "junk"); return b }()},
		{"zero-byterate", func() []byte {
			b := buildWav(t, 16000, 16, 1, 160)
			binary.LittleEndian.PutUint32(b[28:32], 0)
			return b
		}()},
	}
	for _, c := range cases {
		if _, err := Seconds(c.buf); err == nil {
			t.Fatalf("%s: want error, got nil", c.name)
		}
	}
}

func TestIsWav(t *testing.T) {
	wav := buildWav(t, 16000, 16, 1, 160)
	if !IsWav(wav) {
		t.Fatal("want true for riff/wave")
	}
	if IsWav([]byte{0xFF, 0xFB}) {
		t.Fatal("want false for mp3 sync")
	}
	if IsWav(nil) {
		t.Fatal("want false for empty")
	}
}

func TestClamp(t *testing.T) {
	if Clamp(-1) != 0 || Clamp(math.NaN()) != 0 || Clamp(math.Inf(1)) != 0 {
		t.Fatal("clamp negative/nan/inf to 0")
	}
	if Clamp(700) != 600 {
		t.Fatal("clamp above 600")
	}
	if Clamp(42.5) != 42.5 {
		t.Fatal("passthrough")
	}
}
