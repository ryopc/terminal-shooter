'use strict';

/**
 * 3D レンダラー（レイキャスティングベース）
 * Wolfenstein 3D 風の疑似3Dをターミナルで実装
 */

const {
  WIDTH, HEIGHT, HALF_W, SIZES,
  PLAYER, BULLET, EBULLET, EXPLODE, ENEMY_TYPES,
  INIT_LIVES, MAX_LIVES, TICK_MS, MAX_WEAPON,
  EXTRA_LIFE_SCORE, STAGE_CLEAR_LIFE,
  DROP_RATE, ITEM_CHARS, ITEM_COLORS, DROP_WEIGHTS,
  POWER_TICKS, ITEM_FALL_SPD,
  C
} = require('../config');

const { WEAPONS } = require('./weapons');
const { stageData } = require('../story/stages');
const net = require('../net/net');

// レイキャスティングの設定
const FOV = 60; // 視野角（度）
const RAY_COUNT = WIDTH; // 1レイ＝1文字分の水平解像度
const MAX_DEPTH = 20; // 最大描画距離
const WALL_SHADES = ['░', '▒', '▓', '█']; // 距離によるシェーディング

// テクスチャ（簡易版：距離でシェーディング変更）
function getWallShade(distance, maxDistance) {
  const shadeIndex = Math.floor((distance / maxDistance) * WALL_SHADES.length);
  return WALL_SHADES[Math.min(WALL_SHADES.length - 1, Math.max(0, shadeIndex))];
}

// 敵のスプライト表示（簡易版）
function renderSprite(E, sprite, screenBuffer) {
  const { x, y, ch, distance } = sprite;
  
  // スプライトの画面位置を計算
  const screenX = HALF_W + Math.tan((E.playerAngle * Math.PI / 180 - Math.atan2(x - E.px, y - E.py)) * (RAY_COUNT / 2) / (FOV * Math.PI / 180)) * WIDTH / RAY_COUNT;
  
  if (screenX >= 0 && screenX < WIDTH && distance > 0) {
    const screenY = Math.floor(HEIGHT / 2 - (1 / distance) * (HEIGHT / 2));
    const spriteHeight = Math.max(1, Math.floor(HEIGHT / distance));
    
    // スプライトを描画（簡易版：1文字）
    if (screenY >= 0 && screenY < HEIGHT) {
      const screenXInt = Math.floor(screenX);
      if (distance < screenBuffer[screenY][screenXInt].depth) {
        screenBuffer[screenY][screenXInt] = {
          char: ch,
          color: C.enemy,
          depth: distance
        };
      }
    }
  }
}

// 3Dワールドをレンダリング
function render3DWorld(E) {
  const W = E.width, H = E.height;
  const screenBuffer = Array.from({ length: H }, () => 
    Array.from({ length: W }, () => ({ char: ' ', color: C.reset, depth: Infinity })));
  
  // フロアとセーリングを描画（簡易版）
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // 床と天井の簡易シェーディング
      const distanceFromCenter = Math.abs(y - H / 2);
      if (distanceFromCenter > 0) {
        const distance = (H / 2) / distanceFromCenter;
        if (distance < MAX_DEPTH) {
          const shade = Math.floor((distance / MAX_DEPTH) * 3);
          const shadeChars = [' ', '░', '▒', '▓'];
          screenBuffer[y][x] = {
            char: shadeChars[shade],
            color: y > H/2 ? C.dim : C.bold,
            depth: distance
          };
        }
      }
    }
  }
  
  // 壁をレイキャスティングで描画（簡易版：境界を壁として扱う）
  for (let ray = 0; ray < RAY_COUNT; ray++) {
    const rayAngle = E.playerAngle * Math.PI / 180 - (FOV / 2) * Math.PI / 180 + (ray / RAY_COUNT) * FOV * Math.PI / 180;
    
    let distanceToWall = 0;
    let hitWall = false;
    
    const eyeX = Math.sin(rayAngle);
    const eyeY = Math.cos(rayAngle);
    
    while (!hitWall && distanceToWall < MAX_DEPTH) {
      distanceToWall += 0.1;
      
      const testX = E.px + eyeX * distanceToWall;
      const testY = E.py + eyeY * distanceToWall;
      
      // 壁判定（画面境界）
      if (testX < 1 || testX >= W - 1 || testY < 1 || testY >= H - 1) {
        hitWall = true;
        break;
      }
      
      // 簡易的な壁判定：敵が密集している場所を壁とする（実際のゲームではマップデータが必要）
      let enemyDensity = 0;
      for (const enemy of E.enemies) {
        const dx = enemy.x - testX;
        const dy = enemy.y - testY;
        if (dx * dx + dy * dy < 1.0) enemyDensity++;
      }
      if (enemyDensity > 2) { // 3体以上の敵が1マスに集中していたら壁とみなす
        hitWall = true;
        break;
      }
      
      // ボスも同様に扱う
      if (E.boss && !hitWall) {
        const dx = E.boss.x - testX;
        const dy = E.boss.y - testY;
        if (dx * dx + dy * dy < 1.0) {
          hitWall = true;
          break;
        }
      }
    }
    
    // 壁の高さを計算
    const ceiling = (H / 2) - H / (distanceToWall + 0.1);
    const floor = H - ceiling;
    
    // 壁シェーディング
    const shade = getWallShade(distanceToWall, MAX_DEPTH);
    const wallChar = shade;
    
    // 壁を描画
    for (let y = 0; y < H; y++) {
      if (y < ceiling) {
        // 天井
        continue;
      } else if (y > floor) {
        // 床
        continue;
      } else {
        // 壁
        const screenX = Math.floor((ray / RAY_COUNT) * W);
        if (screenX >= 0 && screenX < W) {
          if (distanceToWall < screenBuffer[y][screenX].depth) {
            screenBuffer[y][screenX] = {
              char: wallChar,
              color: C.frame,
              depth: distanceToWall
            };
          }
        }
      }
    }
  }
  
  // スプライト（敵、アイテムなど）を描画
  const sprites = [];
  
  // 敵をスプライトとして追加
  for (const enemy of E.enemies) {
    const dx = enemy.x - E.px;
    const dy = enemy.y - E.py;
    const distance = Math.sqrt(dx * dx + dy * dy);
    // 視野内の敵のみを描画対象にする
    const angleToEnemy = Math.atan2(dy, dx) * 180 / Math.PI;
    const angleDiff = ((angleToEnemy - E.playerAngle + 180) % 360) - 180;
    if (Math.abs(angleDiff) < FOV / 2) {
      sprites.push({
        x: enemy.x,
        y: enemy.y,
        ch: enemy.ch,
        distance: distance
      });
    }
  }
  
  // ボスをスプライトとして追加
  if (E.boss) {
    const dx = E.boss.x - E.px;
    const dy = E.boss.y - E.py;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const angleToEnemy = Math.atan2(dy, dx) * 180 / Math.PI;
    const angleDiff = ((angleToEnemy - E.playerAngle + 180) % 360) - 180;
    if (Math.abs(angleDiff) < FOV / 2) {
      sprites.push({
        x: E.boss.x,
        y: E.boss.y,
        ch: E.boss.ch,
        distance: distance
      });
    }
  }
  
  // アイテムをスプライトとして追加
  for (const item of E.items) {
    const dx = item.x - E.px;
    const dy = item.y - E.py;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const angleToEnemy = Math.atan2(dy, dx) * 180 / Math.PI;
    const angleDiff = ((angleToEnemy - E.playerAngle + 180) % 360) - 180;
    if (Math.abs(angleDiff) < FOV / 2) {
      sprites.push({
        x: item.x,
        y: item.y,
        ch: item.ch,
        distance: distance
      });
    }
  }
  
  // 距離でソート（遠い順に描画）
  sprites.sort((a, b) => b.distance - a.distance);
  
  // スプライトを描画
  for (const sprite of sprites) {
    renderSprite(E, sprite, screenBuffer);
  }
  
  // 画面バッファを文字列に変換
  let out = '\x1b[1;1H';
  for (let y = 0; y < H; y++) {
    out += '\x1b[K';
    for (let x = 0; x < W; x++) {
      const cell = screenBuffer[y][x];
      out += cell.color + cell.char + C.reset;
    }
    out += '\n';
  }
  
  // HUDを描画
  const hearts = '♥'.repeat(Math.max(0, E.lives)) + '♡'.repeat(Math.max(0, INIT_LIVES - Math.min(INIT_LIVES, E.lives)));
  const wname = WEAPONS[E.weapon - 1] ? WEAPONS[E.weapon - 1].name : '';
  const hud = ` SCORE:${String(E.score).padStart(6, '0')}  ${hearts}  ST:${E.stage}/${STAGES.length}  WPN:Lv${E.weapon} ${wname}  [3D MODE] [A]${Math.round(E.playerAngle)}°`;
  out += '\x1b[K' + hud.substring(0, E.width + 14) + C.reset + '\n';
  
  // フッター
  const footer = ' ←→:視点変  AD:左右移動  ↑↓:前後移動  Space/W:射撃  P:一時停止  M:ロビーへ  Q:終了  Z:2D/3D切替';
  out += '\x1b[K' + footer.substring(0, E.width + 22) + C.reset;
  
  process.stdout.write(out);
}

module.exports = { render3DWorld };