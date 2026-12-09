import $ from 'jquery';
import _ from 'lodash';
import AudioFile from './audio_file.js';
import DeeplinkParser from './deeplink_parser.js';
import Utils from './utils.js';

class Player {
  static initClass() {
  
    this.prototype.playing = false;
  
    this.prototype.eventListeners = {};
  }
  constructor(app, elem) {
    this.jumpBackward = this.jumpBackward.bind(this);
    this.jumpForward = this.jumpForward.bind(this);
    this.skipBackward = this.skipBackward.bind(this);
    this.skipForward = this.skipForward.bind(this);
    this.changePlaySpeed = this.changePlaySpeed.bind(this);
    this.currentFile = this.currentFile.bind(this);
    this.loadFile = this.loadFile.bind(this);
    this.attachEvents = this.attachEvents.bind(this);
    this.updateTime = this.updateTime.bind(this);
    this.setInitialTime = this.setInitialTime.bind(this);
    this.setCurrentTime = this.setCurrentTime.bind(this);
    this.checkStopTime = this.checkStopTime.bind(this);
    this.setDuration = this.setDuration.bind(this);
    this.setPlaySpeed = this.setPlaySpeed.bind(this);
    this.playPause = this.playPause.bind(this);
    this.setMediaSessionInfo = this.setMediaSessionInfo.bind(this);
    this.app = app;
    const self = this;
    self.media = elem;
    if (Utils.isIE9()) {
      self.media.preload = "metadata";
    } else {
      self.media.preload = "none";
    }
    this.loadFile();
    this.attachEvents();
    this.setInitialTime();
    this.app.init(self);
    this.app.updateTime(this.currentTimeInSeconds);
  }

  jumpBackward(seconds) {
    seconds = seconds || this.app.options.backwardSeconds;
    return this.media.currentTime = this.media.currentTime - seconds;
  }

  jumpForward(seconds) {
    seconds = seconds || this.app.options.forwardSeconds;
    return this.media.currentTime = this.media.currentTime + seconds;
  }

  skipBackward() {
    this.pause();
    return this.app.extensions.Playlist.playPrevious();
  }

  skipForward() {
    this.pause();
    return this.app.extensions.Playlist.playNext();
  }

  changePlaySpeed(speed) {
    if (!speed) {
      let nextRateIndex = this.app.options.playbackRates.indexOf(this.app.options.currentPlaybackRate) + 1;
      if (nextRateIndex >= this.app.options.playbackRates.length) {
        nextRateIndex = 0;
      }
      speed = this.app.options.playbackRates[nextRateIndex];
    }

    return this.setPlaySpeed(speed);
  }

  currentFile() {
    return this.media.src;
  }

  loadFile() {
    this.pause();
    let files = _.map(this.app.episode.media, (uri, format) => {
      return new AudioFile(format, uri, this.media);
    });

    files = this.filterUnplayable(files);
    files = this.sortByPlayability(files);
    files = this.sortByFormat(files);

    this.src = files[0].uri;

    // If src was already set for the audio element we can immediately set src
    // If we are dealing with Safari 10 or below we also need to do this
    if (this.media.src.length || Utils.isLteSafari10()) {
      this.media.src = this.src;
    }
    return this.setDuration();
  }

  // filter out unplayable files
  filterUnplayable(files) {
    return _.filter(files, file => file.playable !== '');
  }

  // Sort files by probability of the browser to be able to play them
  sortByPlayability(files) {
    return _.sortBy(files, function(file) {
      if (file.playable === 'maybe') { return 1; }
      if (file.playable === 'probably') { return -1; }
      return 0;
    });
  }

  // prefer bandwidth saving formats before others
  sortByFormat(files) {
    return _.sortBy(files, function(file) {
      if ((file.playable === 'probably') && (file.format === 'opus')) { return -100; }
      if ((file.playable === 'probably') && (file.format === 'm4a')) { return -90; }
      if ((file.playable === 'maybe') && (file.format === 'mp3')) { return -90; }
      return 0;
    });
  }

  attachEvents() {
    $(this.media).on('timeupdate', this.updateTime);
    $(this.media).on('loadedmetadata', this.app.mediaLoaded);
    $(this.media).on('loadedmetadata', this.setInitialTime);
    $(this.media).on('durationchange', this.app.mediaLoaded);
    $(this.media).on('canplay', this.app.mediaLoaded);
    $(this.media).on('error', this.app.mediaLoadError);
    return $(this.media).on('ended', this.app.mediaEnded);
  }

  updateTime() {
    this.setCurrentTime();
    return this.checkStopTime();
  }

  setInitialTime() {
    const deeplink = new DeeplinkParser(this.app.options.parentLocationHash);
    if (deeplink.startTime > 0) {
      this.currentTimeInSeconds = deeplink.startTime;
      this.media.currentTime = deeplink.startTime;
    } else {
      this.currentTimeInSeconds = 0;
    }
    this.currentTime = Utils.secondsToHHMMSS(this.currentTimeInSeconds);
    if (deeplink.endTime != null) { return this.stopTime = deeplink.endTime; }
  }

  setCurrentTime(time) {
    if (time) {
      this.currentTimeInSeconds = time;
      this.media.currentTime = time;
    } else {
      this.currentTimeInSeconds = this.media.currentTime;
    }
    // Safari sometimes plays "over the file's end", this prevents
    // the player from displaying a weird time in this case
    if (this.currentTimeInSeconds > this.duration) {
      this.currentTimeInSeconds = this.duration;
    }
    this.currentTime = Utils.secondsToHHMMSS(this.currentTimeInSeconds);
    this.app.updateTime(this.currentTimeInSeconds);
    return this.emitEvent('timeupdate');
  }

  checkStopTime() {
    if (this.stopTime == null) { return; }
    if (this.currentTimeInSeconds >= this.stopTime) {
      this.stopTime = null;
      return this.pause();
    }
  }

  setDuration() {
    let humanDuration, interval;
    if (this.app.episode.duration) {
      humanDuration = Utils.secondsToHHMMSS(_.clone(this.app.episode.duration));
      if (this.app.episode.duration < 3600) {
        humanDuration = humanDuration.replace(/^00:/, '');
      }
      this.app.episode.humanDuration = humanDuration;
      this.duration = this.app.episode.duration;
      return;
    }

    const clear = () => window.clearInterval(interval);

    return interval = window.setInterval((t => {
      if (!(this.media.readyState > 0)) { return; }
      this.app.episode.duration = this.media.duration;
      this.duration = this.media.duration;
      this.app.episode.humanDuration = Utils.secondsToHHMMSS(_.clone(this.app.episode.duration));
      return clear();
    }
    ), 500);
  }

  setPlaySpeed(speed) {
    return this.media.playbackRate = (this.app.options.currentPlaybackRate = speed);
  }

  playPause() {
    if (this.media.paused) {
      return this.play();
    } else {
      return this.pause();
    }
  }

  play() {
    if (!this.media.paused) { return; }

    // set src on first playback to prevent IE from preloading the audio file
    if (!this.media.src) {
      this.media.src = this.src;
    }

    if (this.media.readyState < 2) { // can not play current position
      this.app.theme.addLoadingClass();
    }
    if (this.media.readyState < 1) { // metadata not yet available
      if (this.currentTimeInSeconds && (this.currentTimeInSeconds !== this.media.currentTime)) {
        // temporarily save time because Safari will reset it once metadata was loaded
        const time = this.currentTimeInSeconds;
        var setTime = () => {
          this.media.currentTime = time;
          return $(this.media).off('loadedmetadata', setTime);
        };

        $(this.media).on('loadedmetadata', setTime);
      }
    }

    if (!Utils.isLteIE11()) {
      this.media.play().then(() => this.setMediaSessionInfo()).catch(e => console.debug(e));
    } else {
      this.media.play();
    }
    this.media.playbackRate = this.app.options.currentPlaybackRate;
    this.playing = true;
    return this.app.togglePlayState();
  }

  setMediaSessionInfo() {
    if (!navigator.mediaSession) { return; }

    const artwork = [96, 128, 192, 256, 384, 512].map(size => {
      return {
        src: Utils.scaleImage(this.app.episode.coverUrl, size),
        sizes: `${size}x${size}`,
        type: 'image/png'
      };
  });

    return navigator.mediaSession.metadata = new MediaMetadata({
      title: this.app.episode.title,
      album: this.app.podcast.title,
      artwork
    });
  }

  pause() {
    if (this.media.paused) { return; }
    this.media.pause();
    this.playing = false;
    return this.app.togglePlayState();
  }
  addEventListener(type, listener) {
    return this.eventListeners[type] = listener;
  }

  emitEvent(type, options) {
    if (!this.eventListeners[type]) { return; }
    return this.eventListeners[type](options);
  }
}
Player.initClass();

export default Player;
