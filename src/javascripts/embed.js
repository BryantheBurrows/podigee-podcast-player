import IframeResizer from './iframe_resizer.js';
import SubscribeButtonTrigger from './subscribe_button_trigger.js';

class Iframe {
  constructor(elem){
    this.elem = elem;
    const config = this.elem.getAttribute('data-configuration').replace(/(^\s+|\s+$)/g, '');
    this.id = this.randomId(config);
    this.configuration = typeof config === 'string' ?
      config.match(/^{/) ?
        JSON.parse(config)
      :
        this.getInSiteConfig(config) || {json_config: config}
    :
      config;

    this.configuration.parentLocationHash = window.location.hash;
    this.configuration.embedCode = this.elem.outerHTML;
    try {
      this.configuration.customOptions = JSON.parse(this.elem.getAttribute('data-options'));
    } catch (error) {
      console.debug('[Podigee Podcast Player] data-options has invalid JSON');
    }

    this.url = `${this.origin()}/podigee-podcast-player.html?id=${this.id}&iframeMode=script`;

    this.buildIframe();
    this.setupListeners();
    this.replaceElem();
    if (this.configuration) { this.injectConfiguration(); }
    this.setupSubscribeButton();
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

    return `pdg-${hash.toString(16).substring(1)}`;
  }

  origin() {
    const scriptSrc = this.elem.src || this.elem.getAttribute('src');
    return scriptSrc.match(/(^.*\/)/)[0].replace(/javascripts\/$/, '').replace(/\/$/, '');
  }

  buildIframe() {
    this.iframe = document.createElement('iframe');
    this.iframe.id = this.id;
    this.iframe.scrolling = 'no';
    this.iframe.src = this.url;
    this.iframe.style.border = '0';
    this.iframe.style.overflowY = 'hidden';
    this.iframe.style.transition = 'height 100ms linear';
    this.iframe.style.minWidth = '100%';
    this.iframe.width = '1px';
    this.iframe.title = 'Podcast';
    this.iframe.setAttribute('aria-label', 'Podcast');
    return this.iframe;
  }

  setupListeners() {
    return IframeResizer.listen('resizePlayer', this.iframe);
  }

  setupSubscribeButton() {
    return window.addEventListener('message', (event => {
      let eventData;
      try {
        eventData = JSON.parse(event.data || event.originalEvent.data);
      } catch (error) {
        return;
      }
      if (eventData.id !== this.iframe.id) { return; }
      if (eventData.listenTo !== 'loadSubscribeButton') { return; }

      const subscribeButton = new SubscribeButtonTrigger(this.iframe);
      return subscribeButton.listen();
    }
    ), false);
  }

  replaceElem() {
    this.iframe.className += this.elem.className;
    return this.elem.parentNode.replaceChild(this.iframe, this.elem);
  }

  injectConfiguration() {
    return window.addEventListener('message', (event => {
      let eventData;
      try {
        eventData = JSON.parse(event.data || event.originalEvent.data);
      } catch (error) {
        return;
      }
      if (eventData.id !== this.iframe.id) { return; }
      if (eventData.listenTo !== 'sendConfig') { return; }
      // Only answer our own iframe. Players with the same configuration share an
      // id, and a removed iframe has no window left to post to.
      if (!this.iframe.contentWindow || event.source !== this.iframe.contentWindow) { return; }

      const config = this.configuration.constructor === String ?
        this.configuration
      :
        JSON.stringify(this.configuration);
      return this.iframe.contentWindow.postMessage(config, '*');
    }
    ), false);
  }
}

class Embed {
  constructor() {
    const players = [];
    const elems = document.querySelectorAll('script.podigee-podcast-player, div.podigee-podcast-player');

    if (elems.length === 0) { return; }

    for (var elem of Array.from(elems)) {
      players.push(new Iframe(elem));
    }

    window.podigeePodcastPlayers = players;
  }
}

new Embed();
