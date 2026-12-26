const {ImportError, importTrack} = require('./importTrack');
const {parseDocument} = require('htmlparser2');
const {selectOne} = require('css-select');
const {lineString, featureCollection} = require('@turf/helpers');

module.exports = importTrack('Strava', 'Без входа Strava показывает только картинку карты. Выгрузите GPX в Strava и откройте файл.', async (link, load) => {
  let name = 'strava';
  let {hostname} = new URL(link);

  if (hostname === 'strava.app.link') {
    const {body} = await load(link);
    const match = /(https:\/\/www\.strava\.com\/activities\/\d+)/.exec(body);

    if (match) {
      link = match[1];
    }
  }

  const url = new URL(link);

  if (url.hostname.replace(/^www\./, '') === 'strava.com') {
    const match = /^(\/activities\/(\d+))/.exec(url.pathname);

    if (match) {
      url.pathname = match[1];

      const {body, url: finalUrl} = await load(url.toString());

      // Закрытые и несуществующие тренировки Strava перенаправляет на регистрацию или вход
      if (/^\/(register|login)/.test(new URL(finalUrl).pathname)) {
        throw new ImportError('Strava: тренировка не найдена или закрыта настройками приватности.', 404);
      }

      const data = selectOne('div[data-react-props]', parseDocument(body))?.attribs['data-react-props'];

      if (!data) {
        throw 'no data found';
      }

      const {activity} = JSON.parse(data);

      if (!activity) {
        throw 'no activity data found';
      }

      name = activity.name;

      if (name.includes('заезд') || name.toLowerCase().includes('ride') || name.toLowerCase().includes('biking')) {
        name = `${name} ${match[2]}`;
      }

      const {latlng} = activity.streams || {};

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

  throw new ImportError('Strava: ссылка не поддерживается.', 400);
});
