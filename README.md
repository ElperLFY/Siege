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

## Classes
| Class   | Speed | Damage | Attack speed |
|---------|-------|--------|--------------|
| Samurai | high  | low    | high         |
| Knight  | low   | high   | low          |
