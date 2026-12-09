class PlaylistLoader {
  constructor(app) {
    this.loadEpisodes = this.loadEpisodes.bind(this);
    this.loadNextPage = this.loadNextPage.bind(this);
    this.loadPage = this.loadPage.bind(this);
    this.hasPlaylistUrl = this.hasPlaylistUrl.bind(this);
    this.nextPage = this.nextPage.bind(this);
    this.app = app;
    this.currentPage = 0;
  }

  loadEpisodes() {
    return this.app.podcast.getEpisodes();
  }

  loadNextPage() {
    return this.loadPage(this.nextPage()).done(() => {
      return this.currentPage += 1;
    });
  }

  loadPage(page) {
    return this.app.podcast.fetchEpisodes(null, page);
  }

  hasPlaylistUrl() {
    return (this.app.podcast.playlistUrl != null);
  }

  nextPage() {
    return this.currentPage + 1;
  }
}

export default PlaylistLoader;
