import $ from 'jquery';
import _ from 'lodash';
import rivets from 'rivets';
import Uri from 'urijs';
import Extension from '../extension.js';

class Share extends Extension {
  static initClass() {
    this.extension = {
      name: 'Share',
      type: 'panel'
    };
  
    this.prototype.defaultOptions =
      {showOnStart: false};
  }

  constructor(app) {
    super(app);
    this.shareLinks = this.shareLinks.bind(this);
    this.buildContext = this.buildContext.bind(this);
    this.updateContext = this.updateContext.bind(this);
    this.shareUrl = this.shareUrl.bind(this);
    this.renderPanel = this.renderPanel.bind(this);
    this.attachEvents = this.attachEvents.bind(this);
    this.bindEvents = this.bindEvents.bind(this);
    this.copyUrlAction = this.copyUrlAction.bind(this);
    this.episode = this.app.episode;
    if (!this.episode) { return; }

    if (!this.episode.url) { return; }

    this.options = _.extend(this.defaultOptions, this.app.extensionOptions.Share);

    if (this.options.disabled) { return; }

    this.buildContext();

    this.renderPanel();
    this.renderButton();
    this.attachEvents();

    this.app.theme.addExtension(this);
  }

  shareLinks(currentTimeInSeconds) {
    let shareLinks;
    const url = encodeURI(this.shareUrl());
    const title = encodeURIComponent(this.episode.title);
    const whatsappText = encodeURIComponent(`${this.episode.title}: ${url}`);

    return shareLinks = {
      email: `mailto:?subject=Podcast: ${title}&body=${url}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}&t=${title}`,
      twitter: `https://twitter.com/intent/tweet?url=${url}&text=${title}`,
      whatsapp: `whatsapp://send?text=${whatsappText}`
    };
  }

  audioFileUrl() {
    const url = this.app.episode.media.mp3 || this.app.episode.media.m4a;
    return encodeURI(url);
  }

  buildContext() {
    if (this.context == null) { this.context = {}; }
    this.context.currentTime = this.app.player.currentTime;
    this.context.currentTimeInSeconds = this.app.player.currentTimeInSeconds;
    this.context.shareLinks = this.shareLinks(this.context.currentTimeInSeconds);
    this.context.url = this.shareUrl();
    if (this.context.showUrlWithTime == null) { this.context.showUrlWithTime = false; }
    this.context.updateContext = this.updateContext;
    this.context.embedCode = this.app.episode.embedCode;
    return this.context.showEmbedUrl = this.app.options.configViaJSON;
  }

  updateContext() {
    return this.buildContext();
  }

  shareUrl() {
    // Episodes without a web page have nothing to share (this used to throw).
    if (!this.episode || !this.episode.url) { return ''; }
    const parsed = Uri(this.episode.url);
    if (this.context != null ? this.context.showUrlWithTime : undefined) {
      const time = Math.round(this.context.currentTimeInSeconds);
      return parsed.fragment(`t=${time}`);
    } else {
      return this.episode.url;
    }
  }

  renderPanel() {
    this.panel = $(this.panelHtml());
    rivets.bind(this.panel, this.context);
    this.panel.hide();

    return this.bindEvents();
  }

  attachEvents() {
    return this.app.player.addEventListener('timeupdate', this.buildContext);
  }

  bindEvents() {
    this.panel.find('.share-copy-url').on('focus', this.copyUrlAction);
    this.panel.find('.share-embed-code').on('focus', this.copyUrlAction);
    return this.panel.find("[name='enable-start-at']").on('change', this.toggleStartAt);
  }

  copyUrlAction(event) {
    return event.target.select();
  }

  buttonHtml() {
    return `\
<button class="share-button" title="${this.t('share.episode_url')}" aria-label="${this.t('share.episode_url')}"></button>\
`;
  }

  panelHtml() {
    return `\
<div class="share">
  <h3 class="share-title">${this.t('share.episode')}</h3>
  <ul class="share-social-links">
    <li><a pp-href="shareLinks.facebook" class="share-link-facebook" target="_blank">Facebook</a></li>
    <li><a pp-href="shareLinks.twitter" class="share-link-twitter" target="_blank">Twitter</a></li>
    <li><a pp-href="shareLinks.whatsapp" class="share-link-whatsapp" target="_blank">Whatsapp</a></li>
    <li><a pp-href="shareLinks.email" class="share-link-email" target="_blank">${this.t('share.email')}</a></li>
  </ul>
  <div class="share-episode-link">
    <h3>${this.t('share.copy_episode_link')}</h3>
    <p>
      <input class="share-copy-url" pp-value="url">
    </p>
  </div>
  <div class="share-deeplink">
    <input type="checkbox" pp-checked="showUrlWithTime" pp-on-change="updateContext">
    ${this.t('share.start_at')}
    <input type="text" pp-value="currentTime" disabled="disabled">
  </div>
  <div class="share-embed" pp-show="showEmbedUrl">
    <h3>${this.t('share.embed_player')}</h3>
    <input class="share-embed-code" pp-value="embedCode"/>
  </div>
</div>\
`;
  }
}
Share.initClass();

export default Share;
