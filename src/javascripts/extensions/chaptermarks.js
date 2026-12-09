import $ from 'jquery';
import _ from 'lodash';
import rivets from 'rivets';
import Utils from '../utils.js';
import Extension from '../extension.js';

class ChapterMark {
  static initClass() {
  
    this.prototype.defaultHtml =
      `\
<li pp-data-start="start" class="chaptermark">
  <img pp-src="image" pp-if="image" class="chaptermark-image"/>
  <span class="chaptermark-start">{ start }</span>
  <span class="chaptermark-title">{ title }</span>
  <a pp-if="href" pp-href="href" target="_blank" class="chaptermark-href">
  <svg id="icon-chain" viewBox="0 0 26 28">
    <title>chain</title>
    <path d="M22.75 19c0-0.406-0.156-0.781-0.438-1.062l-3.25-3.25c-0.281-0.281-0.672-0.438-1.062-0.438-0.453 0-0.812 0.172-1.125 0.5 0.516 0.516 1.125 0.953 1.125 1.75 0 0.828-0.672 1.5-1.5 1.5-0.797 0-1.234-0.609-1.75-1.125-0.328 0.313-0.516 0.672-0.516 1.141 0 0.391 0.156 0.781 0.438 1.062l3.219 3.234c0.281 0.281 0.672 0.422 1.062 0.422s0.781-0.141 1.062-0.406l2.297-2.281c0.281-0.281 0.438-0.656 0.438-1.047zM11.766 7.984c0-0.391-0.156-0.781-0.438-1.062l-3.219-3.234c-0.281-0.281-0.672-0.438-1.062-0.438s-0.781 0.156-1.062 0.422l-2.297 2.281c-0.281 0.281-0.438 0.656-0.438 1.047 0 0.406 0.156 0.781 0.438 1.062l3.25 3.25c0.281 0.281 0.672 0.422 1.062 0.422 0.453 0 0.812-0.156 1.125-0.484-0.516-0.516-1.125-0.953-1.125-1.75 0-0.828 0.672-1.5 1.5-1.5 0.797 0 1.234 0.609 1.75 1.125 0.328-0.313 0.516-0.672 0.516-1.141zM25.75 19c0 1.188-0.484 2.344-1.328 3.172l-2.297 2.281c-0.844 0.844-1.984 1.297-3.172 1.297-1.203 0-2.344-0.469-3.187-1.328l-3.219-3.234c-0.844-0.844-1.297-1.984-1.297-3.172 0-1.234 0.5-2.406 1.375-3.266l-1.375-1.375c-0.859 0.875-2.016 1.375-3.25 1.375-1.188 0-2.344-0.469-3.187-1.313l-3.25-3.25c-0.859-0.859-1.313-1.984-1.313-3.187 0-1.188 0.484-2.344 1.328-3.172l2.297-2.281c0.844-0.844 1.984-1.297 3.172-1.297 1.203 0 2.344 0.469 3.187 1.328l3.219 3.234c0.844 0.844 1.297 1.984 1.297 3.172 0 1.234-0.5 2.406-1.375 3.266l1.375 1.375c0.859-0.875 2.016-1.375 3.25-1.375 1.188 0 2.344 0.469 3.187 1.313l3.25 3.25c0.859 0.859 1.313 1.984 1.313 3.187z"></path>
  </svg>
  </a>
</li>\
`;
  }
  constructor(data, callback) {
    this.cleanData = this.cleanData.bind(this);
    this.render = this.render.bind(this);
    this.data = data;
    this.cleanData();
    this.callback = callback;
  }

  cleanData() {
    this.data.start = this.data.start.split('.')[0];
    return this.data.startInSeconds = Utils.hhmmssToSeconds(this.data.start);
  }

  render() {
    this.elem = $(this.defaultHtml);
    rivets.bind(this.elem, this.data);
    this.elem.on('click', this.data, this.callback);

    return this.elem;
  }
}
ChapterMark.initClass();

class ChapterMarks extends Extension {
  static initClass() {
    this.extension = {
      name: 'ChapterMarks',
      type: 'panel'
    };
  
    this.prototype.defaultOptions =
      {showOnStart: false};
  }

  constructor(app) {
    super(app);
    this.click = this.click.bind(this);
    this.renderPanel = this.renderPanel.bind(this);
    this.attachEvents = this.attachEvents.bind(this);
    this.setActiveMark = this.setActiveMark.bind(this);
    this.activateMark = this.activateMark.bind(this);
    this.deactivateAll = this.deactivateAll.bind(this);
    this.buttonHtml = this.buttonHtml.bind(this);
    this.panelHtml = this.panelHtml.bind(this);
    this.options = _.extend(this.defaultOptions, this.app.extensionOptions.ChapterMarks);
    if (this.options.disabled) { return; }

    this.chapters = this.app.episode.chaptermarks;
    if (!this.chapters || !this.chapters.length) { return; }

    this.renderPanel();
    this.renderButton();
    this.attachEvents();

    this.app.theme.addExtension(this);
  }

  click(event) {
    const time = event.data.start;
    this.app.player.setCurrentTime(Utils.hhmmssToSeconds(time));
    return this.app.player.play();
  }

  renderPanel() {
    this.panel = $(this.panelHtml());
    this.panel.hide();
    this.chaptermarks = _.map(this.chapters, item => {
      return new ChapterMark(item, this.click);
    });
    this.chaptermarks = _.sortBy(this.chaptermarks, mark => {
      return mark.data.startInSeconds;
    });
    return _.map(this.chaptermarks, mark => {
      return this.panel.find('ul').append(mark.render());
    });
  }

  attachEvents() {
    return $(this.app.player.media).on('timeupdate', this.setActiveMark);
  }

  setActiveMark() {
    const time = this.app.player.currentTimeInSeconds;
    if (time <= Utils.hhmmssToSeconds(this.chaptermarks[0].data.start)) {
      this.deactivateAll();
      return this.activateMark(this.chaptermarks[0]);
    } else {
      return _(this.chaptermarks).findLast(mark => {
        const markTime = Utils.hhmmssToSeconds(mark.data.start);
        if (!(time >= markTime)) { return; }

        this.deactivateAll();
        return this.activateMark(mark);
      });
    }
  }

  activateMark(mark) {
    return mark.elem.addClass('active');
  }

  deactivateAll() {
    return this.panel.find('li').removeClass('active');
  }

  buttonHtml() {
    return `\
<button class="chaptermarks-button" title="${this.t('chaptermarks.show')}" aria-label="${this.t('chaptermarks.show')}"></button>\
`;
  }

  panelHtml() {
    return `\
<div class="chaptermarks">
  <h3>${this.t('chaptermarks.title')}</h3>

  <ul></ul>
</div>\
`;
  }
}
ChapterMarks.initClass();

export default ChapterMarks;
