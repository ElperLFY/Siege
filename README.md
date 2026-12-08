# Siege

Base for a 2.5D action game in HTML/JS, Hero Siege style.

## Run locally
The game loads JSON with `fetch`, so it needs a local server (not `file://`):

    python -m http.server 8000

Then open http://localhost:8000

## Structure
    index.html          screens: title, class select, game
    css/style.css       UI styles
    data/classes.json   class stats (add new classes here)
    data/config.json    canvas, world and audio paths
    js/main.js          boot + screen switching
    js/classes.js       loads and renders class cards
    js/game.js          game loop, movement, attack, 2.5D rendering
    js/audio.js         music + sfx (missing files are ignored)
    assets/audio/music  menu.mp3, game.mp3
    assets/audio/sfx    click.wav, attack.wav, hit.wav
    assets/images/classes   class artwork (samurai.png, knight.png)
    assets/images/sprites   knight/samurai atlas (.png + .json) cut from source/CharacterSpriteSheet.png

## Controls
- Move: WASD or arrow keys
- Crouch: hold C or Ctrl while grounded; movement speed is reduced
- Jump: Space
- Down slam: press C or Ctrl while airborne to dive down and damage nearby enemies on impact; has a 3-second cooldown shown in the HUD
- Attack: click or press J
- Samurai ability 1: press 1 to throw the katana; it damages enemies along its path, then automatically returns
- Menu: Esc

Down-slam damage scales inversely with walk speed as a weight proxy. With the current class stats, the Samurai deals 18 damage and the Knight deals 50 damage per slam.

## Zombie types
| Zombie | Health | Speed | Contact damage |
|--------|-------:|------:|---------------:|
| Shambler | 36 | 55 | 8 |
| Runner | 22 | 122 | 7 |
| Brute | 90 | 38 | 22 |
| Stalker | 48 | 82 | 13 |

Zombies spawn with weighted variety. Each type has its own size, color, overhead health bar, movement speed, and contact damage.

## Level progression
- Each level starts a finite enemy wave. Level 1 requires 8 kills; each new level adds 4 more enemies to the quota.
- Once the quota is reached and the arena is clear, the sealed red neon door opens into a dark void.
- The portal is fixed into a stone wall at the far edge of the arena; the player cannot walk behind or over the wall. Approach the doorway to descend to the next level.
- The battlefield is enclosed by dark masonry walls with no blood-moon background; side and rear boundaries constrain player movement.
- Enemy health, speed, damage, and size increase as levels rise; spawn pacing also becomes faster and the number of simultaneous enemies grows.
- Level 1 uses all four zombie types. Level 2 favors tougher types, Level 3 heavily favors Brutes and Stalkers, and Level 4 onward spawns only Brutes and Stalkers.

## Arena
The gameplay canvas fills the browser viewport and resizes with the window. Rendering uses a capped device-pixel ratio for sharper display on high-density screens.

## Classes
| Class   | Health | Speed | Damage | Attack speed |
|---------|-------:|-------|-------:|-------------:|
| Samurai | 80     | high  | 8      | 2.2          |
| Knight  | 175    | low   | 30     | 0.72         |
