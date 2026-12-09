import $ from 'jquery';
import _ from 'lodash';
import rivets from 'rivets';
import Utils from './utils.js';
import CustomStyles from './custom_styles.js';
import SubscribeButton from './extensions/subscribe_button.js';

class Theme {
  static initClass() {
  
    this.prototype.html = null;
  
    this.prototype.activePanel = null;
  }
  constructor(app) {
    this.themeConfig = this.themeConfig.bind(this);
    this.orFunction = this.orFunction.bind(this);
    this.context = this.context.bind(this);
    this.render = this.render.bind(this);
    this.updateView = this.updateView.bind(this);
    this.addCustomStyles = this.addCustomStyles.bind(this);
    this.loadThemeFiles = this.loadThemeFiles.bind(this);
    this.loadInternalTheme = this.loadInternalTheme.bind(this);
    this.loadHtml = this.loadHtml.bind(this);
    this.loadCss = this.loadCss.bind(this);
    this.bindCoverLoad = this.bindCoverLoad.bind(this);
    this.handleConnectionClick = this.handleConnectionClick.bind(this);
    this.initializeSpeedToggle = this.initializeSpeedToggle.bind(this);
    this.changeActiveButton = this.changeActiveButton.bind(this);
    this.removeButtons = this.removeButtons.bind(this);
    this.removePanels = this.removePanels.bind(this);
    this.addButton = this.addButton.bind(this);
    this.addExtension = this.addExtension.bind(this);
    this.togglePanel = this.togglePanel.bind(this);
    this.app = app;
    this.loadThemeFiles();
    this.addCustomStyles();
  }

  themeConfig() {
    const options = this.app.extensionOptions.SubscribeBar;
    if ((options != null ? options.disabled : undefined) === false) {
      SubscribeButton.load(this.app);
    }
    return {
      showSubscribeBar: (options != null ? options.disabled : undefined) === false,
      showSubscribeButton: !this.app.isInAMPMode(),
      translations: {
        playPause: this.t('theme.playPause'),
        backward: this.t('theme.backward'),
        forward: this.t('theme.forward'),
        changePlaybackSpeed: this.t('theme.changePlaybackSpeed'),

        allEpisodes: this.t('subscribeBar.allEpisodes'),
        podcastOnItunes: this.t('subscribeBar.podcastOnItunes'),
        podcastOnSpotify: this.t('subscribeBar.podcastOnSpotify'),
        podcastOnDeezer: this.t('subscribeBar.podcastOnDeezer'),
        podcastOnAlexa: this.t('subscribeBar.podcastOnAlexa'),
        podcastOnPodimo: this.t('subscribeBar.podcastOnPodimo'),
        subscribe: this.t('subscribeBar.subscribe')
      },
      customOptions: this.app.customOptions,
      or: this.orFunction,
      locale: this.app.i18n.locale
    };
  }

  // used in template to fall back to arg2 if arg1 is undefined or null
  orFunction(arg1, arg2) {
    return arg1 || arg2;
  }

  context() {
    const attrs = _.merge(this.app.episode, this.app.podcast.forTheme(), this.themeConfig());
    // hide All Episodes link when on the page that is linked to
    if ((this.app.options.theme === 'default') && Utils.onSameUrl(attrs.podcastUrl)) {
      attrs.podcastUrl = null;
    }
    return attrs;
  }

  t(key) {
    return this.app.i18n.t(key);
  }
  render() {
    // Older themes write custom tags as <progressbar/>. Since jQuery 3.5 that no
    // longer closes the tag, so expand it to keep those themes working.
    const html = this.html.replace(/<(progressbar)(\s[^<>]*?)?\s*\/>/gi, '<$1$2></$1>');
    this.elem = $(html);
    this.view = rivets.bind(this.elem, this.context());
    $(this.app.elemClass).replaceWith(this.elem);

    this.addEmbedModeClass();
    this.findElements();
    this.bindCoverLoad();
    this.initializeSpeedToggle();

    return this.elem;
  }

  updateView() {
    return this.view.update(this.context());
  }

  addCustomStyles() {
    const tag = new CustomStyles(this.app.options.customStyle).toStyleTag();
    if (!tag) { return; }
    return $('head').append(tag);
  }

  loadThemeFiles() {
    const theme = this.app.options.theme || 'default';
    const themeHtml = this.app.options.themeHtml || theme.html;
    const themeCss = this.app.options.themeCss || theme.css;
    if (themeHtml && themeCss) {
      this.loadCss(themeCss);
      return this.loadHtml(themeHtml);
    } else if (theme.constructor === String) {
      return this.loadInternalTheme(theme, themeHtml, themeCss);
    }
  }

  loadInternalTheme(name, themeHtml, themeCss) {
    const pathPrefix = `themes/${name}/index`;
    this.loadCss(themeCss || `${pathPrefix}.css?${this.app.version}`);
    return this.loadHtml(themeHtml || `${pathPrefix}.html?${this.app.version}`);
  }

  loadHtml(path) {
    const loaded = $.Deferred();
    const self = this;
    if (this.app.origin && (path.indexOf('http') !== 0)) {
      $.ajax(`${this.app.origin}/${path}`).done(html => {
        self.html = html;
        return loaded.resolve();
      });
    } else {
      $.get(path).done(html => {
        self.html = html;
        return loaded.resolve();
      });
    }

    return this.loaded = loaded.promise();
  }

  loadCss(path) {
    path = this.app.origin && (path.indexOf('http') !== 0) ? `${this.app.origin}/${path}` : path;
    const style = $('<link>').attr({
      href: path,
      rel: 'stylesheet',
      type: 'text/css',
      media: 'all'
    });
    if (!this.stylesheetExists(path)) {
      return $('head').append(style);
    }
  }

  stylesheetExists(path) {
    let result = false;
    const stylesheets = document.querySelectorAll('link');
    for (var stylesheet of Array.from(stylesheets)) {
      if (stylesheet.href === path) {
        result = true;
      }
    }

    return result;
  }

  addPlayingClass() {
    this.elem.addClass('playing');
    this.playPauseElement[0].title = this.t('theme.pause');
    return this.playPauseElement[0].setAttribute('aria-label', this.t('theme.pause'));
  }

  removePlayingClass() {
    this.elem.removeClass('playing');
    this.playPauseElement[0].title = this.t('theme.play');
    return this.playPauseElement[0].setAttribute('aria-label', this.t('theme.play'));
  }

  addLoadingClass() {
    this.removePlayingClass();
    return this.elem.addClass('loading');
  }

  removeLoadingClass() {
    return this.elem.removeClass('loading');
  }

  addFailedLoadingClass() {
    return this.elem.addClass('error-loading');
  }

  addEmbedModeClass() {
    const modeClass = `mode-${this.app.options.iframeMode}`;
    return this.elem.addClass(modeClass);
  }

  findElements() {
    this.audioElement = this.elem.find('audio');
    this.progressBarElement = this.elem.find('progressbar');
    this.playPauseElement = this.elem.find('.play-button');
    this.backwardElement = this.elem.find('.backward-button');
    this.forwardElement = this.elem.find('.forward-button');
    this.skipForwardElement = this.elem.find('.skip-forward-button');
    this.skipBackwardElement = this.elem.find('.skip-backward-button');
    this.speedElement = this.elem.find('.speed-toggle');
    this.speedSelectElement = this.elem.find('.speed-select');
    this.coverImage = this.elem.find('.cover-image');
    this.subscribeButton = this.elem.find('.subscribe-button');

    this.subscribeButton.on('click', () => {
      this.app.emit('subscribeIntent', 'subscribeButton');
      return SubscribeButton.open(this.app);
    });

    this.connectionLinks = this.elem.find('.podcast-connections-items a');
    this.connectionLinks.on('click', this.handleConnectionClick);

    this.buttons = this.elem.find('.buttons');
    this.panels = this.elem.find('.panels');
    if (!this.app.isInIframeMode() && !this.app.options.startPanels) { this.panels.hide(); }
    if (this.app.isInIframeMode()) { return this.subscribeButton.hide(); }
  }

  bindCoverLoad() {
    return this.coverImage.on('load', () => {
      return this.app.sendSizeChange();
    });
  }

  handleConnectionClick(event) {
    const link = event.currentTarget;
    const linkTarget = link.attributes['pp-href'].value;
    const service = linkTarget.split('.')[1];
    return this.app.emit('subscribeIntent', service);
  }

  initializeSpeedToggle() {
    this.speedElement.text('1x');
    return this.speedSelectElement.val('1.0');
  }

  changeActiveButton(event) {
    const button = $(event.target);
    if (button.hasClass('button-active')) {
      button.removeClass('button-active');
      return;
    }

    this.buttons.find('.button-active').removeClass('button-active');
    return button.addClass('button-active');
  }

  removeButtons() {
    return this.buttons.empty();
  }

  removePanels() {
    return this.panels.empty();
  }

  addButton(button) {
    this.buttons.append(button);
    return button.on('click', this.changeActiveButton);
  }

  addExtension(extension) {
    this.addButton(extension.button);
    this.panels.append(extension.panel);

    if (extension.name() === this.app.options.startPanel) {
      extension.button.trigger('click');
    }

    if (this.app.options.startPanels && (this.app.options.startPanels.indexOf(extension.name()) !== -1)) {
      extension.panel.show();
      this.panels.toggleClass(`${extension.panel[0].className}-open`);
    }

    if (!this.app.options.startPanel && this.app.isInIframeMode()) {
      this.buttons.hide();
      return this.panels.hide();
    }
  }

  animationOptions() {
    return {
      duration: 300,
      step: _.debounce(this.app.sendSizeChange, 50)
    };
  }
  togglePanel(elem) {
    if (!elem) { return; }
    if (this.app.isInMultiPanelMode()) {
      elem.slideToggle(this.animationOptions());
      return this.panels.toggleClass(`${elem[0].className}-open`);
    } else {
      if (this.activePanel != null) {
        if (this.activePanel === elem) {
          if (!this.app.isInIframeMode()) {
            this.activePanel.slideToggle(this.animationOptions());
            this.panels.slideToggle(this.animationOptions());
            this.panels.removeClass(`${elem[0].className}-open`);
            return this.activePanel = null;
          }
        } else {
          this.activePanel.slideToggle(this.animationOptions());
          elem.slideToggle(this.animationOptions());
          this.panels.addClass(`${elem[0].className}-open`);
          return this.activePanel = elem;
        }
      } else {
        if (!this.app.isInIframeMode()) {
          this.panels.slideToggle(this.animationOptions());
        }
        elem.slideToggle(this.animationOptions());
        this.panels.addClass(`${elem[0].className}-open`);
        return this.activePanel = elem;
      }
    }
  }
}
Theme.initClass();

export default Theme;
