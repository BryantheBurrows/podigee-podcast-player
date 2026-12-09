import $ from 'jquery';
import _ from 'lodash';
import rivets from 'rivets';
import Extension from '../extension.js';

class Download extends Extension {
  static initClass() {
    this.extension = {
      name: 'Download',
      type: 'panel'
    };
  
    this.prototype.defaultOptions =
      {showOnStart: false};
  }

  constructor(app) {
    super(app);
    this.prepareDownloadLinks = this.prepareDownloadLinks.bind(this);
    this.renderPanel = this.renderPanel.bind(this);
    this.options = _.extend(this.defaultOptions, this.app.extensionOptions.Download);
    if (this.options.disabled) { return; }

    this.episode = this.app.episode;
    if (!this.episode) { return; }
    if (!this.episode.media) { return; }

    this.prepareDownloadLinks();

    this.renderPanel();
    this.renderButton();

    this.app.theme.addExtension(this);
  }

  prepareDownloadLinks() {
    return this.episode.downloadLinks = _.map(this.episode.media, (value, key, object)=> {
      if (!value) { return; }
      const url = value.replace(/source=\w*/g, 'source=webplayer-download');
      const filename= value.substring(value.lastIndexOf('/')+1).split('?')[0];
      const newObject = {
        cssClass: `download-link download-link-${key}`,
        filename,
        type: key,
        url
      };
      return newObject;
    });
  }

  renderPanel() {
    this.panel = $(this.panelHtml());
    rivets.bind(this.panel, this.episode);
    return this.panel.hide();
  }

  buttonHtml() {
    return `\
<button class="download-button" title="${this.t('download.episode')}" aria-label="${this.t('download.episode')}"></button>\
`;
  }

  panelHtml() {
    return `\
<div class="download">
  <h3 class="download-title">${this.t('download.episode')}</h3>
  <div class="icon icon-download"></div>
  <ul class="download-links">
    <li pp-each-link="downloadLinks">
      <a pp-href="link.url" pp-download="link.filename" pp-class="link.cssClass" target="_blank">{ link.type }</a>
    </li>
  </ul>
</div>\
`;
  }
}
Download.initClass();

export default Download;
