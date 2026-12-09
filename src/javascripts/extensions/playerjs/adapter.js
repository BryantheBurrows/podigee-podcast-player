class Adapter {
  constructor(app, receiver) {
    this.app = app;
    this.receiver = receiver;
    this.player = this.app.player;
    this.setupEvents();
    this.setupMethods();
  }

  setupEvents() {
    this.app.addEventListener('subscribeIntent', payload => {
      return this.receiver.emit('subscribeIntent', payload);
    });

    this.player.media.addEventListener('playing', () => {
      return this.receiver.emit('play');
    });

    this.player.media.addEventListener('pause', () => {
      return this.receiver.emit('pause');
    });

    this.player.media.addEventListener('ended', () => {
      return this.receiver.emit('ended');
    });

    this.player.media.addEventListener('timeupdate', () => {
      return this.receiver.emit('timeupdate', {
        seconds: this.player.media.currentTime,
        duration: this.player.media.duration
      }
      );
    });

    this.player.media.addEventListener('progress', () => {
      return this.receiver.emit('buffered',
        {percent: this.player.media.buffered.length});
    });

    return this.player.media.addEventListener('seeked', () => {
      return this.receiver.emit('seeked');
    });
  }

  setupMethods() {
    this.receiver.on('play', () => {
      return this.player.play();
    });

    this.receiver.on('pause', () => {
      return this.player.pause();
    });

    this.receiver.on('getPaused', callback => {
      return callback(this.player.media.paused);
    });

    this.receiver.on('getCurrentTime', callback => {
      return callback(this.player.media.currentTime);
    });

    this.receiver.on('setCurrentTime', value => {
      return this.player.media.currentTime = value;
    });

    this.receiver.on('getDuration', callback => {
      return callback(this.player.media.duration);
    });

    return this.receiver.on('setConfiguration', configuration => {
      return this.app.initConfiguration(configuration).loaded.done(configuration => {
        return this.app.switchEpisode(this.app.episode);
      });
    });
  }
}

export default Adapter;
