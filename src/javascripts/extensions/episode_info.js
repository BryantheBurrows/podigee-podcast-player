import $ from 'jquery';
import _ from 'lodash';
import rivets from 'rivets';
import Extension from '../extension.js';

class EpisodeInfo extends Extension {
  static initClass() {
    this.extension = {
      name: 'EpisodeInfo',
      type: 'panel'
    };
  
    this.prototype.defaultOptions =
      {showOnStart: false};
  }

  constructor(app) {
    super(app);
    this.renderPanel = this.renderPanel.bind(this);
    this.options = _.extend(this.defaultOptions, this.app.extensionOptions.EpisodeInfo);
    if (this.options.disabled) { return; }

    this.episode = this.app.episode;
    if (!this.episode) { return; }
    if (!this.episode.description) { return; }

    this.renderPanel();
    this.renderButton();

    this.app.theme.addExtension(this);
  }

  renderPanel() {
    this.panel = $(this.panelHtml());
    rivets.bind(this.panel, this.episode);
    return this.panel.hide();
  }

  buttonHtml() {
    return `\
<button class="episode-info-button" title="${this.t('episode_info.more_info')}" aria-label="${this.t('episode_info.more_info')}"></button>\
`;
  }

  panelHtml() {
    return `\
<div class="episode-info">
  <h3>${this.t('episode_info.title')}</h3>
  <h3 class="episode-title" pp-html="title"></h3>
  <p class="episode-subtitle" pp-html="subtitle"></p>
  <p class="episode-description" pp-html="description | description"></p>
</div>\
`;
  }
}
EpisodeInfo.initClass();

export default EpisodeInfo;
