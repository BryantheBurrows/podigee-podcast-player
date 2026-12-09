import TinyColor from 'tinycolor2';

class CustomStyles {
  constructor(config) {
    this.toStyleTag = this.toStyleTag.bind(this);
    this.buildCSS = this.buildCSS.bind(this);
    this.buildColors = this.buildColors.bind(this);
    this.config = config;
  }

  toStyleTag() {
    if (!this.config) { return; }
    const style = document.createElement('style');
    style.textContent = this.buildCSS();
    return style;
  }

  buildCSS() {
    const colors = this.buildColors();
    return `\
.podcast-player { \
background-color: ${this.background}; \
color: ${this.text}; \
} \
\
.podcast-player a, \
.podcast-player .episode-basic-info .episode-title, \
.podcast-player .episode-title a { \
color: ${this.primary}; \
} \
\
.podcast-player a:hover, \
.podcast-player .episode-basic-info .episode-title:hover, \
.podcast-player .episode-title a:hover { \
color: ${this.primaryHover}; \
} \
\
.podcast-player .buttons button { \
color: ${this.text}; \
} \
\
.podcast-player .buttons button:hover, \
.podcast-player .buttons button.button-active { \
color: ${this.primary}; \
} \
\
.podcast-player .episode-basic-info .episode-subtitle { \
color: ${this.text}; \
} \
\
.podcast-player .controls .play-button { \
border-color: ${this.progressBar}; \
color: ${this.progressBar}; \
} \
\
.podcast-player .controls .play-button:hover { \
border-color: ${this.progressBarAlt}; \
color: ${this.progressBarAlt}; \
} \
\
.podcast-player .controls-advanced button { \
color: ${this.primary}; \
} \
\
.podcast-player .progress-bar .progress-bar-rail { \
background: ${this.progressBar}; \
} \
\
.podcast-player .progress-bar-played { \
background: ${this.primary}; \
} \
\
.podcast-player .progress-bar-loaded { \
background: ${this.text}; \
} \
\
.podcast-player .panels { \
color: ${this.text}; \
} \
\
.podcast-player .panels .chaptermarks ul li:hover, \
.podcast-player .panels .playlist ul li:hover { \
background-color: ${this.backgroundHover}; \
} \
\
.podcast-player .panels .transcript .transcript-text li:hover { \
color: ${this.textHover}; \
} \
\
.podcast-player .panels .chaptermarks ul li.active, \
.podcast-player .panels .playlist ul li.active, \
.podcast-player .panels .transcript .transcript-text li.active { \
color: ${this.primary}; \
} \
\
.podcast-player .panels .share .share-copy-url, \
.podcast-player .panels .share .share-embed-code { \
border-color: ${this.text}; \
color: ${this.text}; \
} \
\
.podcast-player .footer button { \
border-color: ${this.primary}; \
color: ${this.primary}; \
} \
\
.podcast-player .footer button:hover { \
border-color: ${this.primaryHover}; \
color: ${this.primaryHover}; \
}\
`;
  }

  buildColors() {
    this.primary = new TinyColor(this.config.primary);
    this.primaryHover = this.getHoverColor(this.primary);
    this.background = new TinyColor(this.config.background);
    this.backgroundHover = this.getHoverColor(this.background);
    this.text = this.config.text ?
      new TinyColor(this.config.text)
    :
      this.getContrastColor(this.background);
    this.textHover = this.getHoverColor(this.text);
    this.progressBar = this.getProgressColor(this.textHover);
    return this.progressBarAlt = this.getHoverColor(this.progressBar);
  }

  getContrastColor(color) {
    color = color.clone();
    const newColor = color.clone();
    if (color.getBrightness() >= 190) {
      return color.darken(70);
    } else if ((color.getBrightness() >= 155) && (color.getBrightness() < 190)) {
      return color.darken(45);
    } else if ((color.getBrightness() < 155) && (color.getBrightness() >= 50)) {
      return color.lighten(45);
    } else {
      return color.lighten(70);
    }
  }

  getHoverColor(color) {
    color = color.clone();
    const newColor = color.clone();
    if (color.getBrightness() < 50) {
      return color.lighten(15);
    } else {
      return color.darken(10);
    }
  }

  getProgressColor(color) {
    color = color.clone();
    const newColor = color.clone();
    if (color.getBrightness() < 50) {
      return color.darken(10);
    } else {
      return color.lighten(30);
    }
  }
}

export default CustomStyles;
