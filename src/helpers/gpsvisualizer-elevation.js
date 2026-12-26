const got = require('got');
const {parseDocument} = require('htmlparser2');
const {selectOne} = require('css-select');
const FormData = require('form-data');
const Crypto = require('crypto');
const NodeCache = require('node-cache');
const {ImportError} = require('./importTrack');

const cache = new NodeCache({
  stdTTL: 3600,
  useClones: false,
});

module.exports = async (gpx_string) => {
  try {
    const cid = Crypto.createHash('md5').update(gpx_string).digest('hex').toUpperCase();

    if (cache.has(cid)) {
      return cache.get(cid);
    }

    const instance = got.extend({prefixUrl: 'https://www.gpsvisualizer.com', timeout: {request: 60000}});

    const form = new FormData();
    form.append('submitted', 'Convert & add elevation');
    form.append('remote_data', '');
    form.append('convert_format', 'gpx');
    form.append('convert_delimiter', 'tab');
    form.append('units', 'metric');
    form.append('add_elevation', 'auto');
    form.append('profile_x', 'distance');
    form.append('profile_y', 'altitude');
    form.append('uploaded_file_1', Buffer.from(gpx_string), {
      filename: 'track.gpx',
      contentType: 'application/gpx+xml',
    });

    const {body} = await instance.post('convert?output_elevation', {
      body: form,
    });

    const href = selectOne('a[href^="/download/convert/"]', parseDocument(body))?.attribs.href;

    if (!href) {
      throw 'can not fetch elevation link';
    }

    const {body: gpx} = await instance(href.replace(/^\//, ''));

    cache.set(cid, gpx);

    return gpx;
  }
  catch (e) {
    console.error(e);

    throw new ImportError('Не удалось получить высоты от GPSVisualizer. Попробуйте позже.', 422);
  }
};
