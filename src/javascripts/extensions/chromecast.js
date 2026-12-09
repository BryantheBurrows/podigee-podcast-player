import $ from 'jquery';
import Extension from '../extension.js';

class ChromeCast extends Extension {
  static initClass() {
    this.extension = {
      name: 'ChromeCast',
      type: 'player'
    };
  
    //private
  
    this.scriptUrl = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js';
  }

  constructor(app) {
    super(app);
    this.onInitSuccess = this.onInitSuccess.bind(this);
    this.onError = this.onError.bind(this);
    this.sessionListener = this.sessionListener.bind(this);
    this.receiverListener = this.receiverListener.bind(this);
    this.initializeUI = this.initializeUI.bind(this);
    this.renderButton = this.renderButton.bind(this);
    this.onRequestSessionSuccess = this.onRequestSessionSuccess.bind(this);
    this.buildMediaInfo = this.buildMediaInfo.bind(this);
    this.onMediaError = this.onMediaError.bind(this);
    this.onLaunchError = this.onLaunchError.bind(this);
    this.app = app;
    window['__onGCastApiAvailable'] = (loaded, errorInfo) => {
      if (loaded) {
        this.player = this.app.player.media;
        return this.initializeCastApi();
      } else {
        return console.debug(errorInfo);
      }
    };

    $.getScript(ChromeCast.scriptUrl);
  }

  togglePlayState() {
    if (this.paused()) { return this.play(); } else { return this.pause(); }
  }

  initializeCastApi() {
    const sessionRequest = new chrome.cast.SessionRequest(
      chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID);
    const apiConfig = new chrome.cast.ApiConfig(sessionRequest,
      this.sessionListener, this.receiverListener);
    return chrome.cast.initialize(apiConfig, this.onInitSuccess, this.onError);
  }

  onInitSuccess() {}
    //console.debug('onInitSuccess:', arguments)

  onError() {}
    //console.debug('onError:', arguments)

  sessionListener(session) {
    //console.debug('sessionListener:', arguments)
    return this.onRequestSessionSuccess(session);
  }

  receiverListener(event) {
    if (event === chrome.cast.ReceiverAvailability.AVAILABLE) {
      this.renderButton();
      return this.app.theme.addButton(this.button);
    }
  }

  initializeUI() {
    const elem = this.app.elem.find('.chromecast-ui');

    return elem.show();
  }

  renderButton() {
    this.button = $(this.buttonHtml());
    this.button.on('click', () => {
      this.active = true;
      return chrome.cast.requestSession(this.onRequestSessionSuccess, this.onLaunchError);
    });

    this.castButton = this.button.find('.chromecast-button');
    return this.castReceiver = this.button.find('.chromecast-receiver');
  }

  buttonHtml() {
    return `\
<button class="chromecast-ui">
  <img class="chromecast-button" title="${this.t('chromecast.play')}" src="images/chromcast.png"/>
  <span class="chromecast-receiver"></span>
</button>\
`;
  }

  onRequestSessionSuccess(event) {
    this.session = event;
    this.castReceiver.text(`Receiver: ${event.receiver.friendlyName}`);

    const request = new chrome.cast.media.LoadRequest(this.buildMediaInfo());
    request.autoplay = false;
    return this.session.loadMedia(request, this.onMediaDiscovered.bind(this, 'loadMedia'), this.onMediaError);
  }

  buildMediaInfo() {
    const mediaInfo = new chrome.cast.media.MediaInfo(this.player.src, 'audio/mpeg');
    mediaInfo.duration = this.player.duration;

    const metadata = new chrome.cast.media.MusicTrackMediaMetadata();
    const image = new chrome.cast.Image(this.app.episode.logo_url);
    metadata.title = this.app.episode.title;
    metadata.images = [image];
    mediaInfo.metadata = metadata;

    return mediaInfo;
  }

  onMediaDiscovered(how, media) {
    return this.currentMedia = media;
  }

  play() {
    return this.currentMedia.play(null, this.onPlaySuccess, this.onPlayError);
  }

  pause() {
    return this.currentMedia.pause(null, this.onPlaySuccess, this.onPlayError);
  }

  paused() {
    return this.currentMedia.playerState === 'PAUSED';
  }

  onPlaySuccess() {}
    //console.debug('onPlaySuccess', arguments)

  onPlayError() {}
    //console.debug('onPlayError', arguments)

  onMediaError() {}
    //console.debug('onMediaError:', arguments)

  onLaunchError() {}
}
ChromeCast.initClass();
//console.debug('onLaunchError:', arguments)

export default ChromeCast;
