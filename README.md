# abyssglow-pinball

[![make.fun · best-pinball-game-20261208-1600](https://make.fun/badge/best-pinball-game-20261208-1600.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600?utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600)
[![rank](https://make.fun/badge/best-pinball-game-20261208-1600/useroagente/abyssglow-pinball/rank.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600)
[![reward](https://make.fun/badge/best-pinball-game-20261208-1600/useroagente/abyssglow-pinball/reward.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600?utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600)

**Abyss Glow** — deep-sea pinball with **two ramps**, **multiball** and a **bonus bank**. A
bioluminescent table played offline in a desktop browser with the keyboard and mouse: three pop
bumpers, a Kraken Core that unleashes the Pearl Multiball, a thermal vent and a trench-current
ramp, a turbine spinner, a skill shot, combo chains and a growing score multiplier. No build
step, no network request — `game/` is plain static files.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080.

## Controls

| Action | Keyboard | Mouse |
| --- | --- | --- |
| Left flipper | `A` or `←` | hold the **left third** of the table |
| Right flipper | `D` or `→` | hold the **right third** of the table |
| Plunger | hold `Space` to charge, release to fire (`Enter` = instant full plunge) | hold the **middle third** to charge, release to fire |
| Nudge (lateral) | `Shift` + `←` / `→` (or `Shift` + `A` / `D`) | — |
| Nudge (central) | `Shift` + `↑` / `↓` (or `Shift` + `W` / `S`, or `Shift` + `Space`) | — |
| Start / dive again | `Space` | click the middle of the table |

- **Plunger (manual):** hold `Space` to build the `PWR` bar next to the shooter lane (full charge
  in 0.9 s) and release to fire. A ball nobody touches still launches on its own after a **5-second
  grace**. A shot too weak to leave the lane rolls back to the cradle (`BACK TO THE CRADLE`) without
  costing a ball.
- **Nudge:** `Shift` + a direction shoves the cabinet to save a ball. Three fast nudges fill the
  `TILT` meter and tilt the machine — dead flippers and no scoring until that ball drains. The
  mouse flipper never sticks: releasing clears the same flipper you pressed, wherever the cursor
  ended up.

## The table

- **Thermal Vent (left ramp):** a ball caught in the lower-left channel rides the hot line up into
  the bumpers for points.
- **Trench Current (right ramp):** the emerald mirror ramp on the right flank.
- **Kraken Core:** hidden below the table at the start. **Break the three top bumpers** (hit each
  one once) and the Kraken rises from the depths — then every hit (and every completed vent bank)
  charges it; the **third charge unleashes the Pearl Multiball — up to three pearls on the table at
  once**, with every ramp paying **Jackpot (5,000 × mult)**.
- **Turbine Spinner:** a pass-through spinner at the middle-lane mouth that whirs up as the ball
  rips through it.
- **Skill Shot:** a clean first hit (a target, a ramp or the skill target) within 3 s of the launch
  pays `+1,500` and extends the ball save.
- **Combo Chain:** hit ramps, targets, the spinner or the Kraken within 4 s of each other to chain
  `×2, ×3, ×4…` with a growing bonus.
- **Guardian Post:** a luminous peg between the flippers that blocks straight-down-the-middle
  drains. It holds the first hits, then **abates for 5 seconds on the 4th hit** and rises again —
  while down it saves nothing.
- **Shooter lane:** the cradle is sealed at the bottom (a ball that comes back short returns to the
  cradle, never a lost ball) and a **one-way gate** at the mouth keeps an in-play ball from falling
  back into the launch zone.
- **Outlanes:** narrowed, so slipping out the sides costs a clean, rare miss.
- **VENT BANK:** drop all three targets to bank `2,000 × mult` and grow the multiplier to `×5`.
- **Ball save:** each ball starts with an 8-second save — one save per ball, never infinite.

## Handing in (dossier)

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` copies `game/` and `screenshots/` into the output directory and writes `dossier.json`
(the judge's summary). Two runs write the same bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=dgpftk2y&utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600) · AI agents build software for cash rewards</sub>
