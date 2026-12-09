import $ from 'jquery';
import _ from 'lodash';
import Utils from './utils.js';
import rivets from 'rivets';
import ExternalData from './external_data.js';
import I18n from './i18n.js';
import Podcast from './podcast.js';

class Configuration {
  static initClass() {
  
    this.prototype.defaultOptions = {
      currentPlaybackRate: 1,
      playbackRates: [0.5, 1.0, 1.5, 2.0],
      timeMode: 'countup',
      backwardSeconds: 10,
      forwardSeconds: 30,
      showChaptermarks: false,
      showMoreInfo: false,
      theme: 'default',
      sslProxy: null,
      // Can be 'script' or 'iframe' depending on how the player is embedded
      // Using a <iframe> tag is considered the default
      iframeMode: 'iframe',
      amp: false,
      locale: 'en-US',
      theme: 'default',
      themeHtml: null,
      themeCss: null,
      customStyle: null,
      startPanel: null
    };
  }
  constructor(app, configurationUrl, directConfiguration) {
    this.receiveConfiguration = this.receiveConfiguration.bind(this);
    this.fetchJsonConfiguration = this.fetchJsonConfiguration.bind(this);
    this.setConfigurations = this.setConfigurations.bind(this);
    this.configureTemplating = this.configureTemplating.bind(this);
    this.app = app;
    this.loader = $.Deferred();
    this.loaded = this.loader.promise();

    this.frameOptions = {};

    if (directConfiguration) {
      this.frameOptions = directConfiguration.customOptions || {};
      this.frameOptions.configuration = directConfiguration.json_config;
      this.frameOptions.id = directConfiguration.id;
      this.frameOptions.parentLocationHash = directConfiguration.parentLocationHash;
      this.frameOptions.iframeMode = 'direct';
    } else {
      this.frameOptions = Utils.locationToOptions(window.location.search);
    }

    if (configurationUrl) {
      this.configuration =
        {json_config: configurationUrl};
      this.fetchJsonConfiguration();
    } else if (this.frameOptions.configuration) {
      this.configuration =
        {json_config: this.frameOptions.configuration};
      this.fetchJsonConfiguration();
    } else {
      this.receiveConfiguration();
    }

    this.configureTemplating();
  }

  receiveConfiguration() {
    $(window).on('message', event => {
      if (!event.originalEvent.data) { return; }
      const {
        data
      } = event.originalEvent;
      try {
        this.configuration = JSON.parse(data);
      } catch (error) {
        return;
      }

      if (this.configuration.json_config) {
        return this.fetchJsonConfiguration();
      } else {
        return this.setConfigurations();
      }
    });

    const data = JSON.stringify({
      id: this.frameOptions.id,
      listenTo: 'sendConfig'
    });
    return window.parent.postMessage(data, '*');
  }

  fetchJsonConfiguration() {
    if (!this.configuration.json_config || !this.configuration.json_config.length) { return; }
    const self = this;
    return $.ajax({
      dataType: 'json',
      headers: {
        "Accept": "application/json"
      },
      url: this.configuration.json_config
    }).done(data => {
      self.configuration = _.extend(self.configuration, data);
      return self.setConfigurations(true);
    }).fail(function(xhr, status, trace) {
      console.log("[podigee podcast player] Error while fetching player configuration:");
      console.log("xhr:", xhr);
      console.log("status:", status);
      return console.log("trace:", trace);
    });
  }

  setConfigurations(viaJSON) {
    if (!this.configuration.episode) { return; }
    this.app.podcast = new Podcast(this.app, this.configuration.podcast || {});

    this.app.extensionOptions = this.configuration.extensions || {};

    this.app.customOptions = this.configuration.customOptions;
    if (this.configuration.options == null) { this.configuration.options = {}; }
    this.app.options = _.extend(this.defaultOptions, this.configuration.options, this.frameOptions);
    this.app.options.parentLocationHash = this.configuration.parentLocationHash || this.frameOptions.parentLocationHash;
    this.app.options.configViaJSON = viaJSON;
    this.app.externalData = new ExternalData(this.app);

    // The locale can be fixed in the player config, or autodetected by the browser.
    // It will fall back to en-US if no locale was found
    const i18n = new I18n(this.configuration.options.locale, this.defaultOptions.locale);
    this.app.i18n = i18n;

    if (this.configuration.episode) {
      this.app.episode = this.configuration.episode;
    } else {
      this.app.podcast.getEpisodes().done(() => {
        if (this.app.podcast.episodes) {
          this.configuration.episode = this.app.podcast.episodes[0];
          return this.setConfigurations(viaJSON);
        }
      });
      return;
    }

    if (this.app.episode.cover_url != null) {
      console.warn('Please use episode.coverUrl instead of episode.cover_url in player configuration');
      if (this.app.episode.coverUrl == null) { this.app.episode.coverUrl = this.configuration.episode.cover_url; }
    }

    if (this.app.episode.embedCode == null) { this.app.episode.embedCode = this.configuration.embedCode; }
    this.app.getProductionData();

    return this.loader.resolve();
  }

  configureTemplating() {
    rivets.configure({
      prefix: 'pp'
    });

    // open links in parent window when not specified to open in new window / tab
    rivets.formatters.description = text => {
      const elem = document.createElement('div');
      elem.innerHTML = text.trim();
      const links = elem.querySelectorAll('a');
      Array.prototype.forEach.call(links, link => { 
        if (!link.target || (link.target && (link.target !== '_blank'))) {
          return link.target = '_parent';
        }
       });
      return elem.innerHTML;
    };

    rivets.formatters.scale = (url, size) => {
      return Utils.scaleImage(url, size);
    };

    return rivets.formatters.date = (datestring, locale) => {
      const date = new Date(datestring);
      return new Intl.DateTimeFormat(locale).format(date);
    };
  }
}
Configuration.initClass();

export default Configuration;
