# Afterglowing

This fork is set up as a personal player for weekly progressive house and trance radio shows, with phone alerts when a new episode comes out.
It's built on the Podigee Podcast Player below.

**Live player:** https://bryantheburrows.github.io/podigee-podcast-player/

- **Shows** are listed in [`radio/shows.json`](radio/shows.json). Each one has an Apple Podcasts ID, a search term or a feed address, so the checker can find the current feed even if a show changes host. Shows with `link` only (A State of Trance, Group Therapy, Future Sound of Egypt) appear as link cards because their full episodes aren't published as podcasts.
- **Every hour** the [Trance Radio workflow](.github/workflows/trance-radio.yml) runs `scripts/update-feeds.mjs`, which reads the feeds, saves the latest 25 episodes per show to `radio/data/`, sends an alert for each new episode, and publishes the site to GitHub Pages.
- **The player page** (`radio/app/`) marks unheard episodes from the last 14 days as *New*, remembers where you stopped in each mix, and can filter by show. A tap on an alert opens the episode.

### One-time setup

1. **Pages:** Settings → Pages → *Build and deployment* → Source: **GitHub Actions**.
2. **Alerts:** install the free [ntfy](https://ntfy.sh) app on your phone and subscribe to a private topic name, for example `trance-radio-` followed by random letters and numbers. Then add it to the repo: Settings → Secrets and variables → Actions → *New repository secret* → name `NTFY_TOPIC`, value = the topic name. Anyone who knows the name could subscribe, so keep it hard to guess.
3. **Actions:** open the Actions tab and allow workflows to run on this fork, then run *Trance Radio* once with *Run workflow*.

The first run only remembers the current episodes; alerts start with the next new one.

### Locally

```
npm install
npm run feeds          # fetch the latest episodes into radio/data/
npm run site:preview   # build everything and open the player at http://localhost:8082
```

---

# Podigee Podcast Player

The Podigee Podcast Player is a state of the art web audio player specially crafted for listening to podcasts.

[Demo](https://www.podigee.com/en/podcast-player/ 'Podigee Podcast Player Demo')

- [Features](#features)
- [Extensions](#extensions)
- [Themes](#themes)
- [Compatibility](#compatibility)
- [Usage](#usage)
- [Who did this?](#who)
- [Contribute](#contribute)
- [License](#license)

## Features

The PPP at it's core is an **embeddable HTML5 audio player**. It supports **theming**, **extensions** and **unicorns**.

## Extensions

The player is extensible and ships with the following default extensions:

- Sharing - This holds sharing options for different social networks, direct link sharing and the embed code.
- Chaptermarks - If the podcaster supplies chaptermarks for an episode listeners can will see where in the episode they currently are and jump to a chaptermark with a click or tap.
- Episode Info - Displays the episode title and description for the episode.
- Playlist - Displays a list of podcast episodes based on as standard podcast RSS feed.
- Transcript - Displays the transcript of an episode, highlights the currently spoken words and allows the listener to search and jump to certain passages by clicking or tapping.
- Chromecast (experimental) - Allows the listener to play the podcast episode on a Chromecast device. This is currently not enabled by default, because it's still in testing and requires a little polishing work.
- Deeplinking - Allows to share an URL in the form https://example.com/ep-1#t=123,321, which will set the player to start with second 123 and play until second 321 (see https://podlove.org/deep-link/ for details).
- Subscribe Bar / Subscribe Button - Shows the Podlove Subscribe Button and Links to iTunes, Spotify, Deezer if configured

## Themes

The player is completely themeable, you can even change the markup! It comes with a responsive default theme. Themes currently available:

- Default - The default theme
- Default dark - A dark version of the default theme
- Minimal - A very minimal theme

You can find some details on how to create your own theme [here](docs/theming.md).

## Compatibility

We aim to support the latest 2-3 versions of modern browsers (Chrome, Edge, Firefox, Safari). Internet Explorer is no longer supported.

## Usage

By default the player is integrated into the page using a `<script>` HTML tag. This is necessary to render the player in an iframe to ensure it does not interfere with the enclosing page's CSS and JS while still being able to resize the player interface dynamically.

### Inline configuration

`data-configuration` should be set to the JS variable name you saved the [configuration](docs/configuration.md) to.

```html
window.playerConfiguration = {
  "episode": {
    "media": {"mp3": "https://example.com/episode-1.mp3"},
    "title": "Transcript Test"
  }
}
<script class="podigee-podcast-player" src="https://player.podigee-cdn.net/podcast-player/javascripts/podigee-podcast-player.js" data-configuration="playerConfiguration"></script>
```

### Remote configuration

`data-configuration` should be set to a URL to a JSON [configuration](docs/configuration.md) file.

```html
<script class="podigee-podcast-player" src="https://player.podigee-cdn.net/podcast-player/javascripts/podigee-podcast-player.js" data-configuration="https://example.com/my-podcast-episode.json"></script>
```

### Simple Iframe with external configuration

If you can't use a `<script>` tag to embed the player, you can also use an `<iframe>` directly like this:

```html
iframe {
  border: none;
  height: 500px;
  width: 100%;
}

<iframe class="podigee-podcast-player" src="https://player.podigee-cdn.net/podcast-player/podigee-podcast-player.html?configuration=https://example.com/my-podcast-episode.json"></iframe>
```

Please note that with this method you need to either specify a `startPanel` to show by default and adjust the iframe height accordingly or disable all extensions to just show the player. With this method the player will not automatically resize when a panel is opened.

## Who

We are [Podigee](https://www.podigee.com "The Podcast Hosting Platform"), an awesome Podcast Hosting Platform.

## Contribute

If you would like to propose new features or have found a bug, please use [Github issues](https://github.com/podigee/podigee-podcast-player/issues) to tell us.

### Development

You need [Node.js](https://nodejs.org/) 22 or newer (there's an `.nvmrc` if you use nvm).

```
npm install        # install dependencies
npm run dev        # build, start a local server on http://localhost:8081 and open the demo page
npm run build      # production build into build/
npm run build:dev  # readable, unminified build into build/
```

`npm run dev` rebuilds the player and reloads the browser whenever a file in `src/` changes.

The demo page in `demo/` uses local sample audio, covers, chapter marks and a transcript, so it works offline.
Try other themes with `?theme=default-dark`, `?theme=minimal` or `?theme=legacy`, and `demo/direct.html` for direct (no iframe) mode.

#### How the build works

- JavaScript lives in `src/javascripts` as ES modules and is bundled by [Vite](https://vite.dev/) into three files in `build/javascripts/`:
  `podigee-podcast-player.js` (the embed loader), `podigee-podcast-player-embed.js` (the player inside the iframe) and `podigee-podcast-player-direct.js` (direct mode).
- Styles are written in Sass (`src/stylesheets`, `src/themes/*/index.scss`) and compiled with [Dart Sass](https://sass-lang.com/dart-sass/).
- The output keeps the same file names and folder layout as before, so existing embed codes keep working.
- The build scripts are in `scripts/build.mjs` and `scripts/dev.mjs`.

## License

[MIT](https://github.com/podigee/podigee-podcast-player/blob/master/LICENSE)

## Credits

Stage-view visuals lead with [Butterchurn](https://github.com/jberg/butterchurn) (MIT), the WebGL port of the MilkDrop engine that [projectM](https://projectm-visualizer.org) (LGPL) recreates, with presets from [butterchurn-presets](https://github.com/jberg/butterchurn-presets) (base, Extra, Extra2 and MilkDrop 1 packs) loaded from jsDelivr. The Artistic style uses [Vanta.js](https://github.com/tengbao/vanta) (MIT) scenes on [three.js](https://threejs.org) (MIT) and, for Topology, [p5.js](https://p5js.org) (LGPL), coloured from the playing show. Both are driven by each episode's beat map.
