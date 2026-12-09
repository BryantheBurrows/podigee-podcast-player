import $ from 'jquery';
import Feed from './feed.js';

class Podcast {
  static initClass() {
  
    this.prototype.feed = null;
  
    this.prototype.episodes = [];
  }
  constructor(app, attributes) {
    this.fetchEpisodes = this.fetchEpisodes.bind(this);
    this.app = app;
    this.attributes = attributes;
    this.assignAttributes();
    this.feed = (this.attributes.feed != null) ?
      new Feed(this.app, this.attributes.feed) : undefined;
  }

  assignAttributes() {
    this.title = this.attributes.title;
    this.subtitle = this.attributes.subtitle;
    this.url = this.attributes.url;
    this.connections = this.attributes.connections;
    return this.language = this.attributes.language;
  }

  forTheme() {
    return {
      podcastTitle: this.title,
      podcastSubtitle: this.subtitle,
      podcastUrl: this.url,
      podcastConnections: this.connections
    };
  }

  hasEpisodes() {
    // has no episodes attribute at all
    if (!this.attributes.episodes && !this.feed) { return false; }
    // if the attribute is a string/URL we can fetch episodes later
    if (!Array.isArray(this.attributes.episodes)) { return true; }
    // if it is an array of episodes or if a feed is defined
    return this.attributes.episodes.length || (this.feed != null);
  }
  getEpisodes() {
    let deferred;
    if ((this.attributes.episodes != null) && this.attributes.episodes.length) {
      if (Array.isArray(this.attributes.episodes)) {
        deferred = $.Deferred();
        this.episodes = this.attributes.episodes;
        deferred.resolve();
        return deferred.promise();
      } else {
        this.playlistUrl = this.attributes.episodes;
        return this.fetchEpisodes(this.playlistUrl, 0);
      }
    } else if (this.feed != null) {
      const self = this;
      const feedResult = this.feed.fetch();
      feedResult.promise.done(episodes => self.episodes = feedResult.episodes);
      return feedResult.promise;
    } else {
      deferred = $.Deferred();
      deferred.resolve();
      return deferred.promise();
    }
  }

  fetchEpisodes(url, page, pageSize) {
    if (url == null) {
      url = this.playlistUrl;
    }

    const self = this;
    if (pageSize == null) { pageSize = 10; }
    const params = {
      page_size: pageSize,
      offset: pageSize * page
    };
    const promise = this.app.externalData.get(url, params);
    promise.done(data => self.episodes = self.episodes.concat(data.episodes));
    return promise;
  }
}
Podcast.initClass();

export default Podcast;
