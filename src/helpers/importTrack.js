const got = require('got');

class ImportError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ImportError';
    this.status = status;
  }
}

/**
 * Оборачивает разбор страницы сервиса: любая неудача становится ImportError с текстом для пользователя
 * @param service - Название сервиса
 * @param hint - Что делать, если трек получить нельзя
 * @param parse - async (link, load) => ({data, geojson, name})
 */
const importTrack = (service, hint, parse) => async link => {
  const load = async url => await got(url, {timeout: {request: 15000}, retry: 1});

  try {
    return await parse(link, load);
  }
  catch (e) {
    if (e instanceof ImportError) {
      throw e;
    }

    console.error(`${service}:`, e?.message || e);

    if (e instanceof got.RequestError) {
      const status = e.response?.statusCode;

      if ([401, 403, 429, 503].includes(status)) {
        throw new ImportError(`${service} не отдаёт страницу автоматическим запросам (ответ ${status}). ${hint}`, 502);
      }

      if ([404, 410].includes(status)) {
        throw new ImportError(`${service}: страница не найдена. Проверьте ссылку.`, 404);
      }

      throw new ImportError(`${service} не отвечает (${status || e.code}). Попробуйте позже. ${hint}`, 502);
    }

    throw new ImportError(`${service}: на странице нет данных трека. ${hint}`, 422);
  }
};

module.exports = {ImportError, importTrack};
