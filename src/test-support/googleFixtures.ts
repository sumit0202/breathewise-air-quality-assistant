/** Sample payloads shaped like the Google Maps Platform API responses we parse. */
export const GOOGLE_GEOCODE = {
  status: 'OK',
  results: [
    {
      formatted_address: 'New Delhi, Delhi, India',
      geometry: { location: { lat: 28.6139, lng: 77.209 } },
      address_components: [
        { long_name: 'New Delhi', short_name: 'New Delhi', types: ['locality', 'political'] },
        {
          long_name: 'Delhi',
          short_name: 'DL',
          types: ['administrative_area_level_1', 'political'],
        },
        { long_name: 'India', short_name: 'IN', types: ['country', 'political'] },
      ],
    },
  ],
};

export const GOOGLE_AIR = {
  dateTime: '2026-11-28T11:00:00Z',
  regionCode: 'in',
  indexes: [
    { code: 'uaqi', displayName: 'Universal AQI', aqi: 12, category: 'Poor air quality' },
    { code: 'ind_cpcb', displayName: 'AQI (IN)', aqi: 342, category: 'Very poor air quality' },
  ],
  pollutants: [
    { code: 'pm25', concentration: { value: 160.4, units: 'MICROGRAMS_PER_CUBIC_METER' } },
    { code: 'pm10', concentration: { value: 240, units: 'MICROGRAMS_PER_CUBIC_METER' } },
    { code: 'no2', concentration: { value: 41.2, units: 'PARTS_PER_BILLION' } },
    { code: 'o3', concentration: { value: 12, units: 'PARTS_PER_BILLION' } },
    { code: 'co', concentration: { value: 900, units: 'PARTS_PER_BILLION' } },
  ],
};

export const GOOGLE_WEATHER = {
  currentTime: '2026-11-28T11:00:00Z',
  weatherCondition: { description: { text: 'Haze' } },
  temperature: { degrees: 16.4, unit: 'CELSIUS' },
  relativeHumidity: 72,
  wind: { speed: { value: 4, unit: 'KILOMETERS_PER_HOUR' } },
};

export const GOOGLE_POLLEN = {
  regionCode: 'US',
  dailyInfo: [
    {
      date: { year: 2026, month: 11, day: 28 },
      pollenTypeInfo: [
        { code: 'GRASS', displayName: 'Grass', indexInfo: { value: 3, category: 'Moderate' } },
        { code: 'TREE', displayName: 'Tree', inSeason: false },
        { code: 'WEED', displayName: 'Weed', indexInfo: { value: 1, category: 'Very low' } },
      ],
    },
  ],
};
