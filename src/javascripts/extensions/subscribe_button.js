class SubscribeButton {
  static open(app) {
    this.app = app;
    const data = JSON.stringify({
      listenTo: 'subscribeButtonTrigger',
      id: this.app.options.id,
      detail : {
        title: this.app.podcast.title,
        subtitle: this.app.podcast.subtitle,
        cover: this.app.episode.coverUrl,
        feeds: [
          {
            url: this.app.podcast.feed.feedUrl, 
            "type": "audio", 
            "format": "mp3",
            "directory-url-itunes": this.app.podcast.connections.itunes
          }
        ],
        options: {
          language: this.app.podcast.language
        }
      }
    });
    return window.parent.postMessage(data, '*');
  }

  static load(app) {
    this.app = app;
    const data = JSON.stringify({
      id: this.app.configuration.frameOptions.id,
      listenTo: 'loadSubscribeButton'
    });
    return window.parent.postMessage(data, '*');
  }
}

export default SubscribeButton;
