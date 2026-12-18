import assert from 'node:assert/strict';
import {
  combineWavBuffers,
  groqChatCompletion,
  groqOrpheusTts,
  splitOrpheusText,
} from '../server/groq.mjs';

function makeWav(samples, { sampleRate = 24000, channels = 1, bits = 16 } = {}) {
  const blockAlign = channels * (bits / 8);
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0); // PCM
  fmt.writeUInt16LE(channels, 2);
  fmt.writeUInt32LE(sampleRate, 4);
  fmt.writeUInt32LE(sampleRate * blockAlign, 8);
  fmt.writeUInt16LE(blockAlign, 12);
  fmt.writeUInt16LE(bits, 14);
  const audio = Buffer.from(samples);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + 8 + fmt.length + 8 + audio.length, 4);
  header.write('WAVE', 8, 'ascii');
  const fmtHeader = Buffer.alloc(8);
  fmtHeader.write('fmt ', 0, 'ascii');
  fmtHeader.writeUInt32LE(fmt.length, 4);
  const dataHeader = Buffer.alloc(8);
  dataHeader.write('data', 0, 'ascii');
  dataHeader.writeUInt32LE(audio.length, 4);
  return Buffer.concat([header, fmtHeader, fmt, dataHeader, audio]);
}

function parseData(bytes) {
  const buffer = Buffer.from(bytes);
  assert.equal(buffer.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buffer.toString('ascii', 8, 12), 'WAVE');
  const fmtStart = 12;
  assert.equal(buffer.toString('ascii', fmtStart, fmtStart + 4), 'fmt ');
  const fmtLength = buffer.readUInt32LE(fmtStart + 4);
  const dataHeader = fmtStart + 8 + fmtLength;
  assert.equal(buffer.toString('ascii', dataHeader, dataHeader + 4), 'data');
  const dataLength = buffer.readUInt32LE(dataHeader + 4);
  return buffer.subarray(dataHeader + 8, dataHeader + 8 + dataLength);
}

const previousFetch = globalThis.fetch;
const previousKey = process.env.GROQ_API_KEY;
const previousTextModel = process.env.GROQ_TEXT_MODEL;
const previousTtsModel = process.env.GROQ_TTS_MODEL;

try {
  const longText = 'PitchReel inspects a public repository. It checks the actual source files. It creates a product story from evidence. '.repeat(7);
  const chunks = splitOrpheusText(longText);
  assert.ok(chunks.length > 1, 'long narration should be chunked');
  assert.ok(chunks.every(chunk => chunk.length <= 200), 'every Orpheus request must be within the documented 200-character limit');
  assert.ok(chunks.every(chunk => chunk.startsWith('[professionally] ')), 'each segment should preserve the selected vocal direction');
  assert.deepEqual(splitOrpheusText(''), []);
  console.log('PASS Orpheus chunking and 200-character guard');

  const wavA = makeWav([1, 2, 3, 4]);
  const wavB = makeWav([5, 6, 7, 8]);
  const combined = combineWavBuffers([wavA, wavB]);
  assert.deepEqual([...parseData(combined)], [1, 2, 3, 4, 5, 6, 7, 8]);
  const badFormat = makeWav([1, 2], { sampleRate: 16000 });
  assert.throws(() => combineWavBuffers([wavA, badFormat]), /different audio formats/);
  assert.throws(() => combineWavBuffers([]), /No narration audio segments/);
  console.log('PASS WAV validation, ordered joining and format mismatch guard');

  process.env.GROQ_API_KEY = 'test-groq-key';
  process.env.GROQ_TEXT_MODEL = 'openai/gpt-oss-20b';
  process.env.GROQ_TTS_MODEL = 'canopylabs/orpheus-v1-english';
  await assert.rejects(() => groqOrpheusTts('x'.repeat(2001), 'hannah', 'warm'), /between 20 and 2,000 characters/);
  let chatCalls = 0;
  let ttsCalls = 0;
  const requestLengths = [];
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/chat/completions')) {
      chatCalls += 1;
      const headers = new Headers(init.headers);
      assert.equal(headers.get('authorization'), 'Bearer test-groq-key');
      const body = JSON.parse(String(init.body));
      assert.equal(body.model, 'openai/gpt-oss-20b');
      assert.deepEqual(body.response_format, { type: 'json_object' });
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 });
    }
    if (String(url).endsWith('/audio/speech')) {
      ttsCalls += 1;
      const headers = new Headers(init.headers);
      assert.equal(headers.get('authorization'), 'Bearer test-groq-key');
      const body = JSON.parse(String(init.body));
      assert.equal(body.model, 'canopylabs/orpheus-v1-english');
      assert.equal(body.voice, 'hannah');
      assert.equal(body.response_format, 'wav');
      assert.ok(body.input.length <= 200);
      requestLengths.push(body.input.length);
      return new Response(makeWav([ttsCalls, ttsCalls + 1]), { status: 200, headers: { 'content-type': 'audio/wav' } });
    }
    throw new Error(`Unexpected mocked request: ${url}`);
  };

  const chat = await groqChatCompletion('Return a JSON status object.');
  assert.equal(chat, '{"ok":true}');
  assert.equal(chatCalls, 1);
  console.log('PASS Groq chat completion request contract');

  const ttsScript = 'This is a narration segment designed to verify that PitchReel can split a longer product demo into safe Orpheus calls and put those spoken sections back together in the right order. '.repeat(5);
  const tts = await groqOrpheusTts(ttsScript, 'hannah', 'Confident, clear, warm product-demo narration.');
  assert.equal(tts.mimeType, 'audio/wav');
  assert.equal(tts.voice, 'hannah');
  assert.ok(tts.billableCharacters >= ttsScript.length);
  assert.ok(Math.abs(tts.estimatedCostUsd - (tts.billableCharacters * 22 / 1_000_000)) < 1e-12);
  assert.ok(tts.segmentCount > 1);
  assert.equal(ttsCalls, tts.segmentCount);
  assert.ok(requestLengths.every(length => length <= 200));
  assert.ok(Buffer.from(tts.audio, 'base64').length > 44);
  console.log(`PASS mocked Groq Orpheus multi-segment generation (${tts.segmentCount} segments)`);
} finally {
  globalThis.fetch = previousFetch;
  if (previousKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = previousKey;
  if (previousTextModel === undefined) delete process.env.GROQ_TEXT_MODEL; else process.env.GROQ_TEXT_MODEL = previousTextModel;
  if (previousTtsModel === undefined) delete process.env.GROQ_TTS_MODEL; else process.env.GROQ_TTS_MODEL = previousTtsModel;
}

console.log('\nAll Groq integration unit checks passed. These tests use mocked HTTP responses; they do not make billable API calls.');
