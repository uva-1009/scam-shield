import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64ToBytes,
  bytesToBase64,
  downsampleFloat32,
  float32ToInt16Pcm,
  int16PcmToFloat32,
} from './pcm';

test('downsampleFloat32 reduces 48kHz signal cleanly to 16kHz', () => {
  const input = new Float32Array(480);
  input.fill(0.5);
  const out = downsampleFloat32(input, 48000, 16000);
  assert.equal(out.length, 160);
  assert.ok(Math.abs(out[0] - 0.5) < 1e-6);
});

test('float32ToInt16Pcm and int16PcmToFloat32 round-trip accurately', () => {
  const samples = new Float32Array([-1, -0.5, 0, 0.5, 1]);
  const int16 = float32ToInt16Pcm(samples);
  assert.equal(int16[0], -32768);
  assert.equal(int16[2], 0);
  assert.equal(int16[4], 32767);

  const bytes = new Uint8Array(int16.buffer);
  const b64 = bytesToBase64(bytes);
  const decodedBytes = base64ToBytes(b64);
  const floats = int16PcmToFloat32(decodedBytes);

  assert.equal(floats.length, 5);
  assert.ok(Math.abs(floats[0] - -1) < 1e-3);
  assert.ok(Math.abs(floats[2] - 0) < 1e-3);
  assert.ok(Math.abs(floats[4] - 1) < 1e-3);
});
