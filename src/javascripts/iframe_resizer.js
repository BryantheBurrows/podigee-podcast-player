class IframeResizer {
  static listen(listenTo, iframe, offset, callback) {
    if (offset == null) { offset = {}; }
    return window.addEventListener('message', (event => {
      let resizeData;
      try {
        resizeData = JSON.parse(event.data || event.originalEvent.data);
      } catch (error) {
        return;
      }

      if (resizeData.id !== iframe.id) { return; }
      if (resizeData.listenTo !== listenTo) { return; }
      if (!iframe.contentWindow || event.source !== iframe.contentWindow) { return; }

      const height = resizeData.height + (offset.height || 0);
      const width = /%$/.test(resizeData.width) ?
        resizeData.width
      :
        resizeData.width + (offset.width || 0);

      iframe.style.height = `${height}px`;
      iframe.style.maxHeight = `${height}px`;
      iframe.style.width = `${width}px`;
      iframe.style.maxWidth = `${width}px`;

      if (callback != null) { return callback(iframe); }
    }
    ), false);
  }
}

export default IframeResizer;
