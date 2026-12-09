import $ from 'jquery';
import rivets from 'rivets';
import Utils from './utils.js';
import Extension from './extension.js';

class ProgressBar extends Extension {
  static initClass() {
    this.extension = {
      name: 'ProgressBar',
      type: 'progress'
    };
  }

  constructor(app) {
    super(app);
    this.init = this.init.bind(this);
    this.switchTimeDisplay = this.switchTimeDisplay.bind(this);
    this.updateBarWidths = this.updateBarWidths.bind(this);
    this.buildTimeString = this.buildTimeString.bind(this);
    this.updateTime = this.updateTime.bind(this);
    this.updateView = this.updateView.bind(this);
    this.updateLoaded = this.updateLoaded.bind(this);
    this.progressClassFromAppId = this.progressClassFromAppId.bind(this);
    this.triggerLoading = this.triggerLoading.bind(this);
    this.triggerPlaying = this.triggerPlaying.bind(this);
    this.triggerLoaded = this.triggerLoaded.bind(this);
    this.handleLetgo = this.handleLetgo.bind(this);
    this.handlePickup = this.handlePickup.bind(this);
    this.jumpToPosition = this.jumpToPosition.bind(this);
    this.handleDrag = this.handleDrag.bind(this);
    this.handleDrop = this.handleDrop.bind(this);
    this.barWidth = this.barWidth.bind(this);
    this.timeRailFactor = this.timeRailFactor.bind(this);
    this.updatePlayed = this.updatePlayed.bind(this);
    if (!this.app.theme.progressBarElement.length) { return; }

    this.elem = this.app.theme.progressBarElement;
    this.player = this.app.player;
    this.media = this.app.player.media;
    this.timeMode = 'countup';

    this.init();
  }

  init() {
    this.render();
    this.findElements();
    this.bindEvents();
    this.hideBuffering();
    return this.updateTime(0);
  }

  showBuffering() {
    return this.bufferingElement.show();
  }

  hideBuffering() {
    return this.bufferingElement.hide();
  }

  switchTimeDisplay() {
    this.timeMode = this.timeMode === 'countup' ?
      'countdown'
    :
      'countup';
    return this.updateTime();
  }

  updateBarWidths() {
    this.updatePlayed();
    return this.updateLoaded();
  }

  buildTimeString(time) {
    let timeString = Utils.secondsToHHMMSS(time);
    if (this.player.duration < 3600) {
      timeString = timeString.replace(/^00:/, '');
    }
    return timeString;
  }

  updateTime(time) {
    if (typeof time !== 'number') { return; }
    const currentTime = time || this.media.currentTime;
    this.timeLeft = this.buildTimeString(this.player.duration - currentTime);
    this.timePlayed = this.buildTimeString(currentTime);

    this.view.update(this.context());

    this.updatePlayed();

    return currentTime;
  }

  updateView() {
    const newElem = $('<progress-bar>');
    this.elem.replaceWith(newElem);
    this.elem = $('progress-bar');
    this.init();
    return this.view.update(this.context());
  }

  updateLoaded(buffered) {
    if (!this.media.seekable.length) { return; }

    const newWidth = this.media.seekable.end(this.media.seekable.length - 1) * this.timeRailFactor();
    return this.loadedElement.css('margin-left', 0).width(newWidth);
  }

  //private

  context() {
    return {
      timeLeft: this.timeLeft,
      timePlayed: this.timePlayed,
      timeCountdown: this.timeMode === 'countdown',
      timeCountup: this.timeMode === 'countup'
    };
  }

  render() {
    const html = $(this.template());
    this.view = rivets.bind(html, this.context());
    this.elem.replaceWith(html);
    return this.elem = $(`.${this.progressClassFromAppId()}`);
  }

  template() {
    return `\
<div class="progress-bar ${this.progressClassFromAppId()}">
  <button class="progress-bar-time-played time-remaining" pp-show="timeCountdown" title="${this.t('progress_bar.switch_time_mode')}" aria-label="${this.t('progress_bar.switch_time_mode')}">-{ timeLeft }</button>
  <button class="progress-bar-time-played time-played" pp-show="timeCountup" title="${this.t('progress_bar.switch_time_mode')}" aria-label="${this.t('progress_bar.switch_time_mode')}">{ timePlayed }</button>
  <div class="progress-bar-rail">
    <span class="progress-bar-loaded"></span>
    <span class="progress-bar-buffering"></span>
    <span class="progress-bar-played"></span>
  </div>
</div>\
`;
  }

  progressClassFromAppId() {
    return `progress-bar-${this.app.elemClass.replace('#','')}`;
  }

  findElements() {
    this.timeElements = this.elem.find('.progress-bar-time-played');
    this.railElement = this.elem.find('.progress-bar-rail');
    this.playedElement = this.elem.find('.progress-bar-played');
    this.loadedElement = this.elem.find('.progress-bar-loaded');
    return this.bufferingElement = this.elem.find('.progress-bar-buffering');
  }

  triggerLoading() {
    this.updateLoaded();
    return this.showBuffering();
  }

  triggerPlaying() {
    this.updateLoaded();
    return this.hideBuffering();
  }

  triggerLoaded() {
    this.updateLoaded();
    return this.hideBuffering();
  }

  handleLetgo(event) {
    $(this.app.elem).off('mousemove');
    $(this.app.elem).off('mouseup');
    $(this.app.elem).off('mouseleave');
    $(this.app.elem).off('touchmove');
    $(this.app.elem).off('touchend');
    return this.handleDrop(event);
  }

  handlePickup(event) {
    if (event.target.className.indexOf('progress-bar-time-played') !== -1) { return; }
    $(this.app.elem).on('mousemove', this.handleDrag);
    $(this.app.elem).on('mouseup', this.handleLetgo);
    $(this.app.elem).on('mouseleave', this.handleLetgo);
    $(this.app.elem).on('touchmove', this.handleDrag);
    return $(this.app.elem).on('touchend', this.handleLetgo);
  }

  bindEvents() {
    this.timeElements.on('click', this.switchTimeDisplay);

    $(this.media).on('timeupdate', this.updateTime)
      .on('play', this.triggerPlaying)
      .on('playing', this.triggerPlaying)
      .on('waiting', this.triggerLoading)
      .on('loadeddata', this.triggerLoaded)
      .on('progress', this.updateLoaded);

    // drag&drop on time rail
    this.elem.on('mousedown', this.handlePickup);
    return this.elem.on('touchstart', this.handlePickup);
  }

  jumpToPosition(position) {
    if (this.player.duration) {
      const pixelPerSecond = this.player.duration/this.barWidth();
      const newTime = pixelPerSecond * position;
      if (newTime !== this.media.currentTime) {
        return this.player.setCurrentTime(newTime);
      }
    }
  }

  handleDrag(event) {
    const position = Utils.calculateCursorPosition(event, this.elem[0]);
    if (position <= this.barWidth()) {
      return this.playedElement.width(position + 'px');
    }
  }

  handleDrop(event) {
    let position = Utils.calculateCursorPosition(event, this.elem[0]);

    // catch drop positions outside of progress bar
    if (position < 0) { position = 0.001; }
    if (position <= this.barWidth()) {
      return this.jumpToPosition(position);
    }
  }

  barWidth() { return this.railElement.width(); }

  timeRailFactor() {
    return this.barWidth()/this.player.duration;
  }

  updatePlayed() {
    const newWidth = (this.media.currentTime || this.player.currentTimeInSeconds) * this.timeRailFactor();
    return this.playedElement.width(newWidth);
  }
}
ProgressBar.initClass();

export default ProgressBar;
