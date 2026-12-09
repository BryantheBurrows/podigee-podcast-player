import $ from 'jquery';

class ExternalData {

  constructor(app) {
    if (app) {
      this.sslProxy = app.options.sslProxy;
    }
  }

  get(url, params) {
    const deferred = $.Deferred();

    url = (url.match(/^http:/) != null) && this.sslProxy ?
      `${this.sslProxy}${url}`
    :
      url;

    $.get(url, (params || {}), data => deferred.resolve(data));

    return deferred.promise();
  }
}

export default ExternalData;
