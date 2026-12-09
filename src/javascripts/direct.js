import SubscribeButtonTrigger from './subscribe_button_trigger.js';
import PodigeePodcastPlayer from './app.js';
import ExternalData from './external_data.js';

class Direct {
  constructor(elem, html, scriptSrc){
    this.playerId = this.playerId.bind(this);
    this.elem = elem;
    if (!this.elem) { return; }

    const config = this.elem.getAttribute('data-configuration').replace(/(^\s+|\s+$)/g, '');
    this.id = this.randomId(config);
    this.configuration = this.getInSiteConfig(config) || {json_config: config};

    try {
      this.configuration.customOptions = JSON.parse(this.elem.getAttribute('data-options'));
    } catch (error) {
      console.debug('[Podigee Podcast Player] data-options has invalid JSON');
    }

    this.configuration.parentLocationHash = window.location.hash;
    this.buildPlayer(html);
    this.configuration.id = this.player.id;
    this.setupSubscribeButton();
    new PodigeePodcastPlayer(`#${this.playerId()}`, this.configuration, scriptSrc);
    this.replaceElem();
  }

  getInSiteConfig(config) {
    let inSiteConfig;
    return inSiteConfig = (() => {
      if (!(config.indexOf('http') === 0) && config.match(/\./) && !config.match(/^\//)) {
      const configSplit = config.split('.');
      let tempConfig = null;
      configSplit.forEach(function(cfg) {
        if (tempConfig === null) {
          return tempConfig = window[cfg];
        } else {
          return tempConfig = tempConfig[cfg];
        }});
      return tempConfig;
    } else {
      return window[config];
    }
    })();
  }

  randomId(string) {
    let hash = 0;
    if (string.length === 0) { return hash; }

    const hsh = char => {
      if (isNaN(char)) { return; }
      hash = ((hash<<5)-hash)+char;
      return hash = hash & hash;
    };

    for (let i = 0, end = string.length, asc = 0 <= end; asc ? i <= end : i >= end; asc ? i++ : i--) { hsh(string.charCodeAt(i)); }

    return hash.toString(16).substring(1);
  }

  buildPlayer(html) {
    this.player = document.createElement('div');
    this.player.id = this.id;
    return this.player.innerHTML = html.replace('player', this.playerId());
  }

  playerId() {
    return `player-${this.id}`;
  }

  setupSubscribeButton() {
    return window.addEventListener('message', (event => {
      let eventData;
      try {
        eventData = JSON.parse(event.data || event.originalEvent.data);
      } catch (error) {
        return;
      }
      if (eventData.id !== this.player.id) { return; }
      if (eventData.listenTo !== 'loadSubscribeButton') {
        const subscribeButton = new SubscribeButtonTrigger(this.player);
        return subscribeButton.listen();
      }
    }
    ), false);
  }

  replaceElem() {
    this.player.className += this.elem.className;
    return this.elem.parentNode.replaceChild(this.player, this.elem);
  }
}


class DirectWrapper {
  constructor() {
    this.setUpPlayers();
  }

  origin(elem) {
    let scriptSrc = elem.src || elem.getAttribute('src');
    if (!window.location.protocol.match(/^https/)) {
      scriptSrc = scriptSrc.replace(/^https/, 'http');
    }
    return scriptSrc.match(/(^.*\/)/)[0].replace(/javascripts\/$/, '').replace(/\/$/, '');
  }


  getDirectHtml(scriptSrc) {
    const externalData = new ExternalData();
    return externalData.get(`${scriptSrc}/podigee-podcast-player-direct.html`);
  }

  appendCss(scriptSrc) {
    const path = `${scriptSrc}/stylesheets/app-direct.css`;
    const style = document.createElement('link');
    style.href = path;
    style.rel = 'stylesheet';
    style.type = 'text/css';
    style.media = 'all';
    return document.querySelector('head').appendChild(style);
  }

  setUpPlayers() {
    const self = this;
    document.addEventListener('DOMContentLoaded', function() {
      if (!window.podigeePlayersLoaded) {
        window.podigeePlayersLoaded = true;
        window.VERSION = Math.round((new Date()).getTime() / 1000);
        const players = [];
        const scriptElem = document.querySelector('script.podigee-podcast-player-direct');
        const elems = document.querySelectorAll('div.podigee-podcast-player-direct');

        if (elems.length) {
          const scriptSrc = self.origin(scriptElem);
          return self.getDirectHtml(scriptSrc).done(html => {
            self.appendCss(scriptSrc);
            for (var elem of Array.from(elems)) {
              players.push(new Direct(elem, html, scriptSrc));
            }
            return window.podigeePodcastPlayers = players;
          });
        }
      }
    });

  }
}

new DirectWrapper();
