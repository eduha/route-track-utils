const {ImportError, importTrack} = require('./importTrack');
const {parseDocument} = require('htmlparser2');
const {selectOne} = require('css-select');
const polyline = require('@mapbox/polyline');
const {lineString, featureCollection} = require('@turf/helpers');

module.exports = importTrack('AllTrails', 'Выгрузите GPX на сайте AllTrails и откройте файл.', async (link, load) => {
  let name = 'alltrails';

  const url = new URL(link);

  if (url.hostname.replace(/^www\./, '') === 'alltrails.com') {
    if (/^\/explore\/map\//.test(url.pathname)) {
      const {body} = await load(url.toString());

      const data = selectOne('div[data-react-class="SearchApp"][data-react-props]', parseDocument(body))?.attribs['data-react-props'];

      if (!data) {
        throw 'no data found';
      }

      const {initialExploreMap} = JSON.parse(data);

      const pointsData = initialExploreMap?.routes?.[0]?.lineSegments?.[0]?.polyline?.pointsData;

      if (!pointsData) {
        throw 'no activity data found';
      }

      name = initialExploreMap.name;

      const latlng = polyline.decode(pointsData);

      if (!latlng || !latlng.length) {
        throw 'no latlng data found';
      }

      const geojson = featureCollection([
        lineString(latlng.map(([lat, lng]) => [lng, lat]), {name}),
      ]);

      return {
        data: JSON.stringify(geojson),
        geojson,
        name,
      }
    }
  }

  throw new ImportError('AllTrails: ссылка не поддерживается.', 400);
});
