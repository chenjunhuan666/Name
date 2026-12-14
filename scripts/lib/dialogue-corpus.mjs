import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const chat = 'thu-coai/CDial-GPT/81064865221d3503251d633f3d0b651004c938a6/data/';
const travel = 'thu-coai/CrossWOZ/df82c9fdff91b9b130f2d6b89110d3870ba6260e/data/crosswoz/';

export const dialogueSources = {
  'chat-toy_train.txt': [chat + 'toy_train.txt', '04b3c4a9c70937dae585abd3832b228e90443d6c8f983530bfb482ef4b352421'],
  'chat-toy_data.json': [chat + 'toy_data.json', '82d0af19b8bb69a523322aa8fb04fe5f270352e83e1cea1f993fa7469126c5f1'],
  'tour-train.json.zip': [travel + 'train.json.zip', 'b81f6a0845011bb4593d21dd58e2d76af4dd5d52e300ecc68cb8dee17ccc3cf8'],
};

const validationSources = {
  'chat-toy_valid.txt': [chat + 'toy_valid.txt', 'b84508ecc6d6b267c4e0cb8c44c4e4e099d913b0c77bfe6bf4e960d9bab678e4'],
  'tour-val.json.zip': [travel + 'val.json.zip', 'b2b717990f6f0a1c98daaf5dc465e61d42f7de69c0d31e88e674275b1f34c94c'],
};

async function load(folder, name, sources) {
  const [url, hash] = sources[name];
  let bytes;
  if (folder === '--download') {
    const response = await fetch('https://raw.githubusercontent.com/' + url);
    if (!response.ok) throw new Error('对话语料下载失败 HTTP ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  } else {
    bytes = await readFile(path.join(folder, name));
  }
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('对话语料内容已变更 ' + name);
  return bytes;
}

// Only read the verified, single-entry CrossWOZ snapshots in memory.
// Decode one session at a time instead of building a 390 MB JSON string.
function* travelSessions(bytes, split) {
  const name = split + '.json';
  if (bytes.readUInt32LE(0) !== 0x04034b50 || bytes.readUInt16LE(8) !== 8
    || bytes.toString('utf8', 30, 30 + bytes.readUInt16LE(26)) !== name) {
    throw new Error('对话压缩包格式变化');
  }
  const start = 30 + bytes.readUInt16LE(26) + bytes.readUInt16LE(28);
  const data = inflateRawSync(bytes.subarray(start, start + bytes.readUInt32LE(18)), {
    maxOutputLength: 400 * 1024 * 1024,
  });
  const end = data.lastIndexOf('}');
  let cursor = data.indexOf('{') + 1;
  while (cursor < end) {
    const delimiter = data.indexOf('\n    },\n', cursor);
    const until = delimiter < 0 ? end : delimiter + 6;
    const block = JSON.parse('{' + data.toString('utf8', cursor, until) + '}');
    yield* Object.values(block);
    cursor = until + 1;
  }
}

// Slot labels are from the source schema. An address or a named venue can
// be mentioned again in a later turn. Never join the two sides after masking.
export function userTurns({ messages }) {
  const entities = new Set();
  for (const { dialog_act } of messages) {
    for (const [, , field, value] of dialog_act) {
      if (value.length >= 2 && /^(名称|地址|电话|车牌|出发地|目的地|周边)/u.test(field)) entities.add(value);
    }
  }
  const longestFirst = [...entities].sort((a, b) => b.length - a.length);
  return messages.filter(({ role }) => role === 'usr').map(({ content }) => {
    for (const entity of longestFirst) content = content.replaceAll(entity, '。');
    return content;
  });
}

// De-duplicate after normalization. Keep real turn boundaries when counting
// adjacent characters, and count a repeated request just once per session.
export function collectTurns(sessions, excluded = new Set()) {
  const turns = new Set();
  const lines = [];
  for (const session of sessions) {
    const kept = [];
    for (const utterance of session) {
      const clean = (utterance.match(/\p{Script=Han}+/gu) ?? []).join('。');
      if (!clean || turns.has(clean) || excluded.has(clean)) continue;
      turns.add(clean);
      kept.push(clean);
    }
    if (kept.length) lines.push(kept.join('。'));
  }
  return { lines, turns };
}

export async function loadDialogues(folder, validation = false, excluded) {
  const sources = validation ? validationSources : dialogueSources;
  const file = (name) => load(folder, name, sources);
  const split = validation ? 'val' : 'train';
  const pairs = await file(validation ? 'chat-toy_valid.txt' : 'chat-toy_train.txt');
  const sessions = pairs.toString('utf8').trim().split(/\r?\n/u).map((line) => line.split('\t'));
  if (!validation) sessions.push(...JSON.parse((await file('chat-toy_data.json')).toString('utf8')).train);
  // CDial-GPT stores the individual tokens of a turn separated by spaces.
  const chat = collectTurns(sessions.map((turns) => turns.map((u) => u.replaceAll(' ', ''))), excluded);
  const archive = await file('tour-' + split + '.json.zip');
  function* requests() {
    for (const session of travelSessions(archive, split)) yield userTurns(session);
  }
  const travel = collectTurns(requests(), new Set([...(excluded ?? []), ...chat.turns]));
  return { chat, travel };
}
