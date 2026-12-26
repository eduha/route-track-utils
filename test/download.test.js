const {test, before, after} = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

// Все https-запросы уходят в локальный сервер, который отвечает по таблице routes
let routes = {};
let mock, app;

https.request = (url, options, callback) => http.request({
  host: '127.0.0.1',
  port: mock.address().port,
  method: options.method,
  path: url.pathname + url.search,
  headers: {...options.headers, host: url.host},
}, callback);

before(async () => {
  mock = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const [status, body, headers] = routes[req.headers.host + req.url] || [500, 'no route'];
      res.writeHead(status, headers || {'content-type': 'text/html'});
      res.end(body);
    });
  });
  await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));

  const express = require('express')();
  express.use('/download.:format(gpx|kml|jpg|json|ics)$', require('body-parser').json(), require('../src/methods/download'));
  app = express.listen(0, '127.0.0.1');
  await new Promise(resolve => app.once('listening', resolve));
});

after(() => {
  app.close();
  mock.close();
});

const importUrl = async (service, link, format = 'json') => {
  const response = await fetch(`http://127.0.0.1:${app.address().port}/download.${format}?${service}=${encodeURIComponent(link)}`);
  return {status: response.status, type: response.headers.get('content-type'), disposition: response.headers.get('content-disposition'), body: await response.text()};
};

const assertError = (response, status, text) => {
  assert.strictEqual(response.status, status);
  assert.match(response.type, /^text\/plain/);
  assert.strictEqual(response.disposition, null);
  assert.match(response.body, text);
};

const attr = data => JSON.stringify(data).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

test('Strava: нынешняя страница без трека', async () => {
  routes = {'www.strava.com/activities/1': [200, fixture('strava-activity.html')]};
  assertError(await importUrl('strava', 'https://www.strava.com/activities/1/overview'), 422, /^Strava: на странице нет данных трека\..*GPX/);
});

test('Strava: короткая ссылка приводит к странице тренировки', async () => {
  routes = {
    'strava.app.link/abc': [200, fixture('strava-app-link.html')],
    'www.strava.com/activities/1': [200, fixture('strava-activity.html')],
  };
  assertError(await importUrl('strava', 'https://strava.app.link/abc'), 422, /^Strava: на странице нет данных трека/);
});

test('Strava: закрытая тренировка перенаправляет на регистрацию', async () => {
  routes = {
    'www.strava.com/activities/1': [302, '', {location: 'https://www.strava.com/register/free'}],
    'www.strava.com/register/free': [200, fixture('strava-register.html')],
  };
  assertError(await importUrl('strava', 'https://www.strava.com/activities/1'), 404, /не найдена или закрыта/);
});

test('Strava: прежний формат страницы разбирается', async () => {
  const props = {activity: {name: 'Morning Ride', streams: {latlng: [[43.1, 76.1], [43.2, 76.3]]}}};
  routes = {'www.strava.com/activities/1': [200, `<div data-react-props="${attr(props)}"></div>`]};
  const response = await importUrl('strava', 'https://www.strava.com/activities/1');
  assert.strictEqual(response.status, 200);
  assert.deepStrictEqual(JSON.parse(response.body).features[0], {type: 'Feature', properties: {name: 'Morning Ride 1'}, geometry: {type: 'LineString', coordinates: [[76.1, 43.1], [76.3, 43.2]]}});
});

test('AllTrails: защита от ботов', async () => {
  routes = {'www.alltrails.com/explore/map/x': [403, fixture('datadome-challenge.html')]};
  assertError(await importUrl('alltrails', 'https://www.alltrails.com/explore/map/x'), 502, /^AllTrails не отдаёт страницу.*403.*GPX/);
});

test('Wikiloc: защита от ботов', async () => {
  routes = {'www.wikiloc.com/cycling-trails/x-1': [403, fixture('cloudflare-challenge.html')]};
  assertError(await importUrl('wikiloc', 'https://www.wikiloc.com/cycling-trails/x-1'), 502, /^Wikiloc не отдаёт страницу.*403.*GPX/);
});

test('Страница без трека, 404 и чужая ссылка', async () => {
  routes = {
    'www.wikiloc.com/a': [200, '<html></html>'],
    'www.wikiloc.com/bad': [200, 'var mapData={"mapData":[]};'],
    'www.wikiloc.com/b': [404, ''],
  };
  assertError(await importUrl('wikiloc', 'https://www.wikiloc.com/a'), 422, /нет данных трека/);
  assertError(await importUrl('wikiloc', 'https://www.wikiloc.com/bad'), 422, /нет данных трека/);
  assertError(await importUrl('wikiloc', 'https://www.wikiloc.com/b'), 404, /не найдена/);
  assertError(await importUrl('wikiloc', 'https://example.com/a'), 400, /не поддерживается/);
  assertError(await importUrl('strava', 'https://www.strava.com/athletes/1'), 400, /не поддерживается/);
  assertError(await importUrl('alltrails', 'https://www.alltrails.com/trail/x'), 400, /не поддерживается/);
});

const elevation = async polyline => await fetch(`http://127.0.0.1:${app.address().port}/download.json?simplify=1&elevation=1`, {
  method: 'POST',
  headers: {'content-type': 'application/json'},
  body: JSON.stringify({polyline}),
});

test('GPSVisualizer: высоты попадают в трек', async () => {
  routes = {
    'www.gpsvisualizer.com/convert?output_elevation': [200, fixture('gpsvisualizer-convert.html')],
    'www.gpsvisualizer.com/download/convert/20260101000000-00001-data.gpx': [200, fixture('gpsvisualizer-result.gpx')],
  };
  const response = await elevation('_p~iF~ps|U_ulLnnqC');
  assert.strictEqual(response.status, 200);
  assert.deepStrictEqual((await response.json()).features[0].geometry.coordinates.map(point => point[2]), [1312, 1274, 1345, 1087]);
});

test('GPSVisualizer: сбой сервиса', async () => {
  routes = {'www.gpsvisualizer.com/convert?output_elevation': [403, fixture('cloudflare-challenge.html')]};
  const response = await elevation('_p~iF~ps|U_mqNvxq`@');
  assert.strictEqual(response.status, 502);
  assert.strictEqual(response.headers.get('content-disposition'), null);
  assert.match(await response.text(), /GPSVisualizer/);
});
