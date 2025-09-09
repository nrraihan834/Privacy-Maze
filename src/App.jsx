import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

// =============================
// Privacy Maze – React MVP
// Single-file component
// Controls: Arrow / WASD or on-screen buttons
// =============================

// --- Level JSON (can be swapped later) ---
const LEVEL = {
  name: "L-01",
  width: 10,
  height: 10,
  grid: [
    "##########",
    "#S..T..D.#",
    "#..##..#.#",
    "#..H...#.#",
    "#.##..P#.#",
    "#....##..#",
    "#..D..T..#",
    "#..##..#.#",
    "#....H..E#",
    "##########",
  ],
  doors: [
    { x: 7, y: 1, puzzle: "sequence", requireShares: 2, of: 3 },
    { x: 3, y: 6, puzzle: "match", requireShares: 2, of: 3 },
  ],
  enemies: [
    { type: "hacker", path: [ [3,3], [6,3], [6,7], [3,7] ] },
    { type: "thief", anchor: [5,8], radius: 3 }, // (reserved; MVP uses only first hacker)
  ],
  tokens: [ [4,1], [6,6] ],
  powerups: [ { type: "stealth", pos: [6,4] } ], // (reserved; MVP not used)
};

// --- Helpers ---
const TILE = {
  WALL: '#', PATH: '.', START: 'S', EXIT: 'E', DOOR: 'D', HACKER: 'H', TOKEN: 'T', POWER: 'P'
};

const DIRS = {
  ArrowUp: [0,-1], ArrowDown: [0,1], ArrowLeft: [-1,0], ArrowRight: [1,0],
  w: [0,-1], s: [0,1], a: [-1,0], d: [1,0],
};

function within(x, y, w, h){ return x>=0 && y>=0 && x<w && y<h; }

function isWall(grid, x, y){
  if(!within(x,y,grid[0].length, grid.length)) return true;
  return grid[y][x] === TILE.WALL;
}

function lineUnblocked(grid, x0, y0, x1, y1){
  // Simple step along axis-aligned lines; assume same row/col
  if(x0 === x1){
    const step = y1>y0?1:-1;
    for(let y=y0+step; y!==y1+step; y+=step){ if(isWall(grid, x0, y)) return false; }
    return true;
  } else if(y0 === y1){
    const step = x1>x0?1:-1;
    for(let x=x0+step; x!==x1+step; x+=step){ if(isWall(grid, x, y0)) return false; }
    return true;
  }
  // Diagonals not used for cone; default conservative
  return false;
}

// --- Sequence puzzle content ---
const SEQ_STEPS = ["Prove", "Verify", "Execute"]; // correct order

export default function App(){
  const grid = useMemo(()=>LEVEL.grid.map(r=>r.split('')), []);
  const [player, setPlayer] = useState(()=>{
    // find S
    for(let y=0;y<LEVEL.height;y++){
      for(let x=0;x<LEVEL.width;x++) if(grid[y][x]==='S') return [x,y];
    }
    return [1,1];
  });
  const [dir, setDir] = useState([0,0]);
  const [shares, setShares] = useState(0);
  const [noise, setNoise] = useState(0);
  const [lives, setLives] = useState(3);
  const [timeMs, setTimeMs] = useState(0);
  const [doorOpen, setDoorOpen] = useState(()=> new Set()); // key: "x,y"
  const [doorLockedTicks, setDoorLockedTicks] = useState(0);
  const [puzzleOpen, setPuzzleOpen] = useState(false);
  const [seqSelection, setSeqSelection] = useState([]); // chosen order
  const [gameOver, setGameOver] = useState(false);
  const [win, setWin] = useState(false);

  // tokens dynamic (remove after pickup)
  const [tokens, setTokens] = useState(()=> LEVEL.tokens.map(t=>({x:t[0], y:t[1]})));

  // Hacker enemy state (MVP one enemy, first in list)
  const hackerPath = LEVEL.enemies[0].path.map(([x,y])=>({x,y}));
  const [hackerIndex, setHackerIndex] = useState(0); // target waypoint index
  const [hackerPos, setHackerPos] = useState({x:hackerPath[0].x, y:hackerPath[0].y});
  const [chaseTicks, setChaseTicks] = useState(0); // when >0 chase player

  const lastMoveDir = useRef([0,0]);
  const straightStreak = useRef(0);

  // Keyboard controls
  useEffect(()=>{
    const handle = (e)=>{
      const key = e.key;
      if(DIRS[key]){
        e.preventDefault();
        setDir(DIRS[key]);
      }
    };
    window.addEventListener('keydown', handle);
    return ()=> window.removeEventListener('keydown', handle);
  },[]);

  // Game loop (10 fps)
  useEffect(()=>{
    if(gameOver || win) return;
    const interval = setInterval(()=>{
      setTimeMs(t=>t+100);
      // door lock countdown
      setDoorLockedTicks(t=> Math.max(0, t-1));

      // move player one step if direction set
      setPlayer(prev=>{
        if(puzzleOpen) return prev; // freeze during puzzle
        const [dx,dy] = dir;
        if(dx===0 && dy===0) return prev;
        const nx = prev[0]+dx, ny = prev[1]+dy;
        // door pass check
        if(isWall(grid, nx, ny)) return prev;
        const tile = grid[ny][nx];
        if(tile==='D'){
          const key = `${nx},${ny}`;
          if(doorOpen.has(key)){
            // can pass
          } else {
            if(doorLockedTicks>0){
              // locked; cannot enter
              return prev;
            }
            // open sequence puzzle per MVP
            setPuzzleOpen(true);
            setSeqSelection([]);
            return prev;
          }
        }
        // movement allowed
        // Noise logic: straight line adds extra
        const same = (lastMoveDir.current[0]===dx && lastMoveDir.current[1]===dy);
        if(same){
          straightStreak.current += 1;
        } else {
          straightStreak.current = 1;
          lastMoveDir.current = [dx,dy];
        }
        setNoise(n=> n + 1 + (straightStreak.current>=4?1:0));
        return [nx, ny];
      });

      // enemy logic
      setHackerPos(pos=>{
        let target = hackerPath[hackerIndex];
        let nx = pos.x, ny = pos.y;
        const step = ()=>{
          if(pos.x<target.x) nx = pos.x+1; else if(pos.x>target.x) nx = pos.x-1;
          else if(pos.y<target.y) ny = pos.y+1; else if(pos.y>target.y) ny = pos.y-1;
        };
        const chase = chaseTicks>0;
        if(chase){
          // greedy step toward player
          const [px,py] = player;
          if(Math.abs(px-pos.x) > Math.abs(py-pos.y)) nx = pos.x + Math.sign(px-pos.x);
          else ny = pos.y + Math.sign(py-pos.y);
          // prevent stepping into walls
          if(isWall(grid, nx, ny)) { nx = pos.x; ny = pos.y; }
        } else {
          step();
          if(nx===target.x && ny===target.y){
            // advance waypoint
            setHackerIndex(i=> (i+1) % hackerPath.length);
          }
        }
        return {x:nx, y:ny};
      });

      // vision detection -> set chase
      setChaseTicks(t=>{
        const [px,py] = player;
        const facing = (()=>{
          // facing = vector to current target
          const tgt = hackerPath[hackerIndex];
          const dx = Math.sign(tgt.x - hackerPos.x);
          const dy = Math.sign(tgt.y - hackerPos.y);
          return [dx,dy];
        })();
        const coneTiles = [];
        const MAX = 5;
        for(let k=1;k<=MAX;k++){
          const tx = hackerPos.x + facing[0]*k;
          const ty = hackerPos.y + facing[1]*k;
          if(!within(tx,ty,LEVEL.width, LEVEL.height) || isWall(grid, tx, ty)) break;
          coneTiles.push([tx,ty]);
        }
        const seen = coneTiles.some(([x,y])=> x===px && y===py) && lineUnblocked(grid, hackerPos.x, hackerPos.y, player[0], player[1]);
        return seen ? 30 : Math.max(0, t-1); // 3s at 10fps
      });

      // collision check (touch = hit)
      setLives(L=>{
        const [px,py] = player;
        if(px===hackerPos.x && py===hackerPos.y){
          // hit
          const next = Math.max(0, L-1);
          if(next===0){}
          return next;
        }
        return L;
      });

      // token pickup
      setTokens(ts=>{
        const [px,py] = player;
        let changed = false;
        const rest = ts.filter(t=>{
          if(t.x===px && t.y===py){ changed = true; return false; }
          return true;
        });
        if(changed) setShares(s=>s+1);
        return rest;
      });

      // win/lose checks
      const [px,py] = player;
      if((grid[py][px]==='E') && shares>=2){
        // mark win
        if(!win){
          // small delay handled by state
        }
        setWin(true);
      }
      if(lives<=0){
        // mark game over
      }
    }, 100);
    return ()=> clearInterval(interval);
  }, [dir, puzzleOpen, gameOver, win, shares, doorOpen, doorLockedTicks, hackerIndex, hackerPath, grid, player, hackerPos, lives, chaseTicks]);

  // Puzzle handlers
  const onSeqPick = (step)=>{
    if(seqSelection.includes(step)) return; // no duplicates
    const next = [...seqSelection, step];
    setSeqSelection(next);
  };

  const resetPuzzle = ()=> setSeqSelection([]);

  const submitPuzzle = ()=>{
    const ok = JSON.stringify(seqSelection) === JSON.stringify(SEQ_STEPS);
    if(ok){
      // open nearest unopened door (player is standing at the door tile)
      const [px,py] = player;
      const key = `${px+dir[0]},${py+dir[1]}`; // the door we bumped into
      setDoorOpen(s=> new Set([...s, key]));
      setPuzzleOpen(false);
    } else {
      // fail -> alarm + lock 5s (50 ticks)
      setDoorLockedTicks(50);
      setPuzzleOpen(false);
      // noise spike visualized by quick increment
      setNoise(n=> n+5);
    }
  };

  // UI helpers
  const tileBg = (ch, x, y)=>{
    if(ch==='#') return "bg-zinc-800 border-zinc-700";
    if(ch==='S') return "bg-emerald-950/40";
    if(ch==='E') return "bg-cyan-900/40";
    if(ch==='D'){
      const key = `${x},${y}`;
      return doorOpen.has(key) ? "bg-cyan-700/50" : (doorLockedTicks>0?"bg-red-700/50":"bg-cyan-800/50");
    }
    return "bg-zinc-900/20";
  };

  const isTokenHere = (x,y)=> tokens.some(t=> t.x===x && t.y===y);

  const onScreenMove = (dx,dy)=> setDir([dx,dy]);

  const resetGame = ()=>{
    window.location.reload();
  };

  return (
    <div className="w-full h-full min-h-[100vh] bg-gradient-to-br from-zinc-950 via-slate-950 to-black text-zinc-100 flex flex-col items-center py-6">
      <h1 className="text-2xl md:text-3xl font-semibold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-emerald-400 to-cyan-400">Privacy Maze – MVP</h1>

      {/* HUD */}
      <div className="mt-4 flex gap-4 items-center flex-wrap">
        <div className="px-3 py-1 rounded-2xl bg-zinc-800/60 shadow">
          Shares <span className="text-emerald-400 font-semibold">{shares}</span>
        </div>
        <div className="px-3 py-1 rounded-2xl bg-zinc-800/60 shadow">
          Noise <span className="text-cyan-400 font-semibold">{noise}</span>
        </div>
        <div className={`px-3 py-1 rounded-2xl shadow ${lives>1?"bg-zinc-800/60":"bg-red-900/60"}`}>
          Lives <span className="font-semibold">{lives}</span>
        </div>
        <div className="px-3 py-1 rounded-2xl bg-zinc-800/60 shadow">
          Time <span className="font-semibold">{(timeMs/1000).toFixed(1)}s</span>
        </div>
        <button onClick={resetGame} className="px-3 py-1 rounded-2xl bg-zinc-800/60 hover:bg-zinc-700 transition">Reset</button>
      </div>

      {/* Legend */}
      <div className="mt-2 text-xs opacity-80 flex gap-4 flex-wrap">
        <div>Controls: Arrow / WASD or buttons</div>
        <div>Goal: Collect ≥2 shares and reach Exit</div>
        <div>Door: Sequence puzzle (Prove → Verify → Execute)</div>
      </div>

      {/* Grid */}
      <div className="mt-6">
        <div className="grid" style={{gridTemplateColumns: `repeat(${LEVEL.width}, 2rem)`, gridTemplateRows: `repeat(${LEVEL.height}, 2rem)`}}>
          {grid.map((row,y)=> row.map((ch,x)=>{
            const isPlayer = (player[0]===x && player[1]===y);
            const isEnemy = (hackerPos.x===x && hackerPos.y===y);
            const showToken = isTokenHere(x,y);
            return (
              <div key={`${x}-${y}`} className={`w-8 h-8 border border-zinc-800/60 ${tileBg(ch,x,y)} relative`}> 
                {/* Tokens / Powerups / Door hints */}
                {ch==='S' && <span className="absolute inset-0 grid place-items-center text-emerald-400 text-xs">S</span>}
                {ch==='E' && <span className="absolute inset-0 grid place-items-center text-cyan-300 text-xs">E</span>}
                {ch==='D' && !doorOpen.has(`${x},${y}`) && doorLockedTicks===0 && (
                  <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] text-cyan-300/80">MPC Gate – need 2/3</span>
                )}
                {showToken && <span className="absolute inset-0 grid place-items-center">🔷</span>}
                {isEnemy && <span className="absolute inset-0 grid place-items-center">🤖</span>}
                {isPlayer && (
                  <motion.span layoutId="player" className="absolute inset-0 grid place-items-center text-emerald-300">
                    🧑‍🚀
                  </motion.span>
                )}
              </div>
            );
          }))}
        </div>
      </div>

      {/* On-screen controls */}
      <div className="mt-6 grid grid-cols-3 gap-2 select-none">
        <div />
        <button onClick={()=>onScreenMove(0,-1)} className="px-4 py-2 rounded-2xl bg-zinc-800/70 hover:bg-zinc-700">↑</button>
        <div />
        <button onClick={()=>onScreenMove(-1,0)} className="px-4 py-2 rounded-2xl bg-zinc-800/70 hover:bg-zinc-700">←</button>
        <div />
        <button onClick={()=>onScreenMove(1,0)} className="px-4 py-2 rounded-2xl bg-zinc-800/70 hover:bg-zinc-700">→</button>
        <div />
        <button onClick={()=>onScreenMove(0,1)} className="px-4 py-2 rounded-2xl bg-zinc-800/70 hover:bg-zinc-700">↓</button>
        <div />
      </div>

      {/* Puzzle Modal (Sequence) */}
      <AnimatePresence>
        {puzzleOpen && (
          <motion.div className="fixed inset-0 bg-black/60 backdrop-blur-sm grid place-items-center z-50" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}>
            <motion.div initial={{scale:0.9, opacity:0}} animate={{scale:1, opacity:1}} exit={{scale:0.95, opacity:0}} className="w-[min(90vw,520px)] rounded-2xl p-5 bg-zinc-900 border border-zinc-700 shadow-2xl">
              <div className="text-lg font-semibold mb-2">Intent Verification</div>
              <div className="text-sm mb-4 text-zinc-300">Arrange the secure sequence to open the MPC Gate.</div>
              <div className="mb-3 flex gap-2 flex-wrap">
                {SEQ_STEPS.map(step=> (
                  <button key={step} onClick={()=>onSeqPick(step)} disabled={seqSelection.includes(step)} className={`px-3 py-2 rounded-xl border ${seqSelection.includes(step)?"opacity-40 cursor-not-allowed":"hover:bg-zinc-800"}`}>
                    {step}
                  </button>
                ))}
              </div>
              <div className="mb-2 text-sm">Chosen order: <span className="text-emerald-300 font-mono">{seqSelection.join(" → ") || '—'}</span></div>
              <div className="flex gap-2 justify-end">
                <button onClick={resetPuzzle} className="px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700">Clear</button>
                <button onClick={()=>setPuzzleOpen(false)} className="px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700">Cancel</button>
                <button onClick={submitPuzzle} className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500">Submit</button>
              </div>
              <div className="mt-3 text-xs text-zinc-400">Hint: Prove → Verify → Execute. Wrong order raises an alarm and locks the gate for 5s.</div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Game Over / Win overlays */}
      <AnimatePresence>
        {lives<=0 && (
          <motion.div className="fixed inset-0 grid place-items-center bg-black/70 z-50" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}>
            <div className="p-6 rounded-2xl bg-zinc-900 border border-zinc-700 text-center">
              <div className="text-2xl font-semibold mb-2 text-red-400">Data Leak! Game Over</div>
              <div className="mb-4 text-sm text-zinc-300">Try a quieter route and avoid the hacker's vision cone.</div>
              <button onClick={()=>window.location.reload()} className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700">Restart</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {win && (
          <motion.div className="fixed inset-0 grid place-items-center bg-black/70 z-50" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}>
            <div className="p-6 rounded-2xl bg-zinc-900 border border-zinc-700 text-center">
              <div className="text-2xl font-semibold mb-2 text-emerald-400">Vault Cleared!</div>
              <div className="mb-4 text-sm text-zinc-300">Stealthy move. You reached the exit with enough shares.</div>
              <button onClick={()=>window.location.reload()} className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700">Play Again</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Footer */}
      <div className="mt-8 text-xs text-zinc-500 opacity-80">
        MVP build • React + Tailwind + Framer Motion • Extendable via Level JSON
      </div>
    </div>
  );
}
