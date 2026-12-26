const {ImportError, importTrack} = require('./importTrack');
const {lineString, featureCollection} = require('@turf/helpers');
const wkx = require('wkx');

module.exports = importTrack('Wikiloc', 'Скачайте GPX на сайте Wikiloc и откройте файл.', async (link, load) => {
  const url = new URL(link);

  if (/wikiloc\.com$/.test(url.hostname)) {
    const {body} = await load(url.toString());

    for (let line of body.split('\n')) {
      if (line.includes('var mapData=')) {
        const data = line.split('var mapData=')[1].trim().replace(/;$/, '');
        const {mapData} = JSON.parse(data);
        const {geom, nom} = mapData[0];
        const name = nom || 'wikiloc';

        const {coordinates} = wkx.Geometry.parseTwkb(new Buffer.from(geom, 'base64')).toGeoJSON();

        if (!coordinates || !coordinates.length) {
          throw 'no coordinates data found';
        }

        const geojson = featureCollection([
          lineString(coordinates, {name}),
        ]);

        return {
          data: JSON.stringify(geojson),
          geojson,
          name,
        };
      }
    }

    throw 'no data found';
  }

  throw new ImportError('Wikiloc: ссылка не поддерживается.', 400);
});
