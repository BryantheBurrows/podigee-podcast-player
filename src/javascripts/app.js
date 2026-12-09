import $ from 'jquery';
import _ from 'lodash';
import Configuration from './configuration.js';
import Theme from './theme.js';
import Player from './player.js';
import ProgressBar from './progress_bar.js';
import Feed from './feed.js';
import ExternalData from './external_data.js';
import ChapterMarks from './extensions/chaptermarks.js';
import Download from './extensions/download.js';
import EpisodeInfo from './extensions/episode_info.js';
import Playlist from './extensions/playlist.js';
import Playerjs from './extensions/playerjs.js';
import Share from './extensions/share.js';
import Transcript from './extensions/transcript.js';

class PodigeePodcastPlayer {
  static initClass() {
    this.defaultExtensions = [
      ProgressBar,
      ChapterMarks,
      Download,
      EpisodeInfo,
      Share,
      Playlist,
      Playerjs,
      Transcript,
    ];
  
    this.prototype.extensions = {};
  
    // at the moment only 'subscribeIntent'
    this.prototype.listener = {};
  
    this.prototype.tempPlayBackSpeed = null;
  }

  constructor(elemClass, configuration, origin) {
    this.emit = this.emit.bind(this);
    this.renderTheme = this.renderTheme.bind(this);
    this.initPlayer = this.initPlayer.bind(this);
    this.init = this.init.bind(this);
    this.switchEpisode = this.switchEpisode.bind(this);
    this.mediaLoaded = this.mediaLoaded.bind(this);
    this.mediaLoadError = this.mediaLoadError.bind(this);
    this.togglePlayState = this.togglePlayState.bind(this);
    this.updateTime = this.updateTime.bind(this);
    this.mediaEnded = this.mediaEnded.bind(this);
    this.adjustPlaySpeed = this.adjustPlaySpeed.bind(this);
    this.bindButtons = this.bindButtons.bind(this);
    this.initializeExtensions = this.initializeExtensions.bind(this);
    this.bindWindowResizing = this.bindWindowResizing.bind(this);
    this.sendSizeChange = this.sendSizeChange.bind(this);
    this.elemClass = elemClass;
    this.version = window.VERSION;
    this.origin = origin;
    this.initConfiguration(undefined, configuration).loaded.done(() => {
      return this.renderTheme().done(() => {
        return this.initPlayer();
      });
    });
  }

  addEventListener(kind, callback) {
    const existingListeners = this.listener[kind];
    if (!existingListeners) {
      this.listener[kind] = [];
    }

    return this.listener[kind].push(callback);
  }

  emit(kind, payload) {
    const callbacks = this.listener[kind];
    if (!callbacks && (callbacks.length !== 0)) { return false; }

    return callbacks.forEach(cb => (typeof cb === 'function' ? cb(payload) : undefined));
  }

  getProductionData() {
    if (!this.episode.productionDataUrl) { return; }

    const self = this;
    return $.getJSON(this.episode.productionDataUrl).done(data => {
      return self.episode.productionData = data.data;
    });
  }

  initConfiguration(configurationUrl, configuration) {
    return this.configuration = new Configuration(this, configurationUrl, configuration);
  }

  renderTheme() {
    const rendered = $.Deferred();
    this.theme = new Theme(this);
    this.theme.loaded.done(() => {
      this.elem = this.theme.render();
      window.setTimeout(this.sendSizeChange, 0);
      $('.loading-animation').remove();
      return rendered.resolve();
    });

    return rendered.promise();
  }

  initPlayer() {
    const mediaElem = this.elem.find('audio')[0];
    return new Player(this, mediaElem, this.options, this.init);
  }

  init(player) {
    this.player = player;
    this.bindButtons();
    this.initializeExtensions();
    return this.bindWindowResizing();
  }

  switchEpisode(episode, activeExtension) {
    this.episode = episode;
    this.theme.updateView();

    this.player.loadFile();
    this.player.setCurrentTime(0);
    this.player.play();
    this.initializeExtensions(activeExtension);
    return this.extensions.ProgressBar.updateView();
  }

  mediaLoaded() {
    window.setTimeout(this.sendSizeChange, 0);
    return this.theme.removeLoadingClass();
  }

  mediaLoadError() {
    window.setTimeout(this.sendSizeChange, 0);
    this.theme.removeLoadingClass();
    this.theme.removePlayingClass();
    this.theme.addFailedLoadingClass();
    return this.extensions.ProgressBar.hideBuffering();
  }

  // initialize elements

  togglePlayState() {
    if (this.player == null) { return; }
    if (this.player.playing) {
      return this.theme.addPlayingClass();
    } else {
      return this.theme.removePlayingClass();
    }
  }

  updateTime(timeInSeconds) {
    const timeString = this.extensions.ProgressBar.updateTime(timeInSeconds);
    return this.adjustPlaySpeed(timeString);
  }

  mediaEnded() {
    this.player.media.currentTime = 0;
    this.extensions.ProgressBar.updateTime();
    return this.theme.removePlayingClass();
  }
  adjustPlaySpeed(timeString) {
    if (!this.episode.productionData) { return; }

    const {
      currentTime
    } = this.player.media;
    const item = $.grep(this.episode.productionData.statistics.music_speech, (item, index) => item.start.indexOf(timeString) !== -1);

    if (item.length) {
      if (item[0].label === 'music') {
        if (this.options.currentPlaybackRate !== 1.0) {
          this.tempPlayBackSpeed = this.options.currentPlaybackRate;
          this.player.setPlaySpeed(1.0);
        }
      } else {
        if (this.tempPlayBackSpeed) {
          this.player.setPlaySpeed(this.tempPlayBackSpeed);
          this.tempPlayBackSpeed = null;
        }
      }
    }

    return this.updateSpeedDisplay();
  }

  bindButtons() {
    const triggerPlayPause = event => {
      event.preventDefault();
      if (this.extensions.ChromeCast && this.extensions.ChromeCast.active) {
        return this.extensions.ChromeCast.togglePlayState();
      } else {
        return this.player.playPause();
      }
    };
    this.theme.playPauseElement.on('click', triggerPlayPause);

    this.theme.backwardElement.on('click', () => {
      return this.player.jumpBackward();
    });

    this.theme.forwardElement.on('click', () => {
      return this.player.jumpForward();
    });

    this.theme.skipBackwardElement.on('click', () => {
      return this.player.skipBackward();
    });

    this.theme.skipForwardElement.on('click', () => {
      return this.player.skipForward();
    });

    this.theme.speedElement.on('click', event => {
      this.player.changePlaySpeed();
      return this.updateSpeedDisplay();
    });

    return this.theme.speedSelectElement.on('change', event => {
      const newSpeed = parseFloat(event.target.value);
      this.player.changePlaySpeed(newSpeed);
      return this.updateSpeedDisplay();
    });
  }

  updateSpeedDisplay() {
    return this.theme.speedElement.text(`${this.options.currentPlaybackRate}x`);
  }

  initializeExtensions(currentlyActiveExtension) {
    const self = this;
    Object.keys(this.extensions).forEach(name => {
      return this.extensions[name].destroy();
    });

    this.extensions = {};
    this.theme.removeButtons();
    this.theme.removePanels();
    return PodigeePodcastPlayer.defaultExtensions.forEach(extension => {
      const {
        name
      } = extension.extension;
      self.extensions[name] = new extension(self);
      if (self.options.startPanels && self.options.startPanels.length) { return; }
      if (currentlyActiveExtension instanceof extension) {
        return self.theme.togglePanel(self.extensions[name].panel);
      }
    });
  }

  bindWindowResizing() {
    return $(window).on('resize', _.debounce(this.sendSizeChange, 250));
  }

  sendSizeChange() {
    const paddingTop = parseInt(this.elem.css('padding-top'), 10);
    const paddingBottom = parseInt(this.elem.css('padding-bottom'), 10);
    const newHeight = this.elem.height() + paddingTop + paddingBottom;
    const resizeData = JSON.stringify({
      id: this.options.id,
      listenTo: 'resizePlayer',
      height: newHeight
    });
    window.parent.postMessage(resizeData, '*');

    return (this.extensions.ProgressBar != null ? this.extensions.ProgressBar.updateBarWidths() : undefined);
  }

  isInMultiPanelMode() {
    return this.options.startPanels && this.options.startPanels.length;
  }

  isInIframeMode() {
    return this.options.iframeMode === 'iframe';
  }

  isInAMPMode() {
    return this.options.amp === true;
  }
}
PodigeePodcastPlayer.initClass();

if (window.inEmbed) {
  window.PodigeePodcastPlayer = PodigeePodcastPlayer;
}

export default PodigeePodcastPlayer;
