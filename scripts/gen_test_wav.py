#!/usr/bin/env python3
"""生成 N 秒静音 WAV（44B 标准头 + 零样本，16kHz/16bit/mono，供需求13/T3.2 wav 上传链路冒烟）。"""
import sys, struct


def gen(seconds, path, sample_hz=16000, bits=16, channels=1):
    byte_rate = sample_hz * channels * bits // 8
    block_align = channels * bits // 8
    data_size = int(seconds * byte_rate)
    hdr = b"RIFF" + struct.pack("<I", 36 + data_size) + b"WAVE"
    hdr += b"fmt " + struct.pack("<IHHIIHH", 16, 1, channels, sample_hz, byte_rate, block_align, bits)
    hdr += b"data" + struct.pack("<I", data_size)
    with open(path, "wb") as f:
        f.write(hdr)
        f.write(b"\x00" * data_size)


if __name__ == "__main__":
    secs = float(sys.argv[1])
    path = sys.argv[2]
    gen(secs, path)
