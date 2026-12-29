'use strict';

/**
 * キーボード入力（raw mode）
 * 既存実装と同じ raw mode で、モードごとにトークンへ変換して配る。
 */
const { stdin } = process;

function setupInput(handler) {
  // if (!stdin.isTTY) {
  //   console.error('⚠️  このゲームはターミナルで実行してください');
  //   process.exit(1);
  // }
  // Note: We don't call setRawMode as it's not available in this environment
  // Instead, we rely on standard stdin event handling
  console.warn('Warning: Using standard input mode (not raw mode)');
  stdin.resume();
  stdin.setEncoding('utf8');
  stdin.on('data', handler);
}

function cleanup() {
  if (typeof stdin.setRawMode === 'function') {
    try { stdin.setRawMode(false); } catch { /* noop */ }
  }
  try { stdin.pause(); } catch { /* noop */ }
  process.stdout.write('\x1b[?25h\x1b[0m\x1b[2J\x1b[H');
}

/** 生キー列 → トークン */
function keyToken(key) {
  // Handle standalone newline/carriage return for enter key
  if (key === '\n' || key === '\r') return 'enter';
  
  // Strip trailing newlines and carriage returns
  let cleanedKey = key;
  while (cleanedKey.endsWith('\n') || cleanedKey.endsWith('\r')) {
    if (cleanedKey.endsWith('\r\n')) {
      cleanedKey = cleanedKey.slice(0, -2);
    } else if (cleanedKey.endsWith('\n') || cleanedKey.endsWith('\r')) {
      cleanedKey = cleanedKey.slice(0, -1);
    }
  }
  
  // If we stripped everything, it was just newlines
  if (cleanedKey === '') {
    // This case shouldn't happen due to the check above, but just in case
    return null;
  }
  
  if (cleanedKey === '\x03') return 'ctrl-c';
  if (cleanedKey === ' ') return 'space';
  if (cleanedKey.length > 1) {
    if (cleanedKey === '\x1b[C' || cleanedKey === '\x1bOC') return 'right';
    if (cleanedKey === '\x1b[D' || cleanedKey === '\x1bOD') return 'left';
    if (cleanedKey === '\x1b[A' || cleanedKey === '\x1bOA') return 'up';
    if (cleanedKey === '\x1b[B' || cleanedKey === '\x1bOB') return 'down';
    if (cleanedKey === '\x1b') return 'esc';
    return null;
  }
  return cleanedKey.toLowerCase();
}

module.exports = { setupInput, cleanup, keyToken };
