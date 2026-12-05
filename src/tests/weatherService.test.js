import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  fetchCurrentWeather,
  reverseGeocode,
  resetAllCache,
  resetWeatherCache,
} from '../services/weatherService';

describe('fetchCurrentWeather', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn();
    resetWeatherCache();
  });

  it('retorna null para coordenadas invalidas', async () => {
    expect(await fetchCurrentWeather(null, null)).toBeNull();
    expect(await fetchCurrentWeather(undefined, undefined)).toBeNull();
    expect(await fetchCurrentWeather(NaN, NaN)).toBeNull();
    expect(await fetchCurrentWeather(0, null)).toBeNull();
  });

  it('retorna dados de clima para resposta bem-sucedida', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        current: { temperature_2m: 22.5, weather_code: 0, wind_speed_10m: 10 },
      }),
    });

    const result = await fetchCurrentWeather(-23.55, -46.63);
    expect(result.temperature).toBe(23);
    expect(result.description).toBe('Céu Limpo');
    expect(result.emoji).toBe('☀️');
    expect(result.windSpeed).toBe(10);
  });

  it('retorna null para resposta HTTP com erro', async () => {
    globalThis.fetch.mockResolvedValue({ ok: false, status: 500 });
    expect(await fetchCurrentWeather(-23.55, -46.63)).toBeNull();
  });

  it('retorna null se current nao existir', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true, json: async () => ({ current: null }),
    });
    expect(await fetchCurrentWeather(-23.55, -46.63)).toBeNull();
  });

  it('retorna null se corpo da resposta for vazio', async () => {
    globalThis.fetch.mockResolvedValue({ ok: true, json: async () => ({}) });
    expect(await fetchCurrentWeather(-23.55, -46.63)).toBeNull();
  });

  it('retorna null se fetch lanca excecao (rede)', async () => {
    globalThis.fetch.mockRejectedValue(new Error('Network error'));
    expect(await fetchCurrentWeather(-23.55, -46.63)).toBeNull();
  });

  it('retorna null se JSON for malformado', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true, json: async () => { throw new Error('Parse error'); },
    });
    expect(await fetchCurrentWeather(-23.55, -46.63)).toBeNull();
  });

  it('usa a URL correta da API Open-Meteo (sintaxe moderna)', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true, json: async () => ({ current: { temperature_2m: 20, weather_code: 1, wind_speed_10m: 5 } }),
    });

    await fetchCurrentWeather(-23.55, -46.63);

    expect(globalThis.fetch).toHaveBeenCalledOnce();
    const url = globalThis.fetch.mock.calls[0][0];
    expect(url).toContain('api.open-meteo.com');
    expect(url).toContain('latitude=-23.55');
    expect(url).toContain('longitude=-46.63');
    // Nova sintaxe: current= em vez de current_weather=true
    expect(url).toContain('current=');
    expect(url).not.toContain('current_weather=true');
  });

  it('retorna descricao correta para codigo WMO 0 (Ceu Limpo)', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true, json: async () => ({ current: { temperature_2m: 30, weather_code: 0, wind_speed_10m: 0 } }),
    });
    expect((await fetchCurrentWeather(0, 0)).description).toBe('Céu Limpo');
    expect((await fetchCurrentWeather(0, 0)).emoji).toBe('☀️');
  });

  it('retorna descricao para codigo WMO 95 (Trovoada)', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true, json: async () => ({ current: { temperature_2m: 20, weather_code: 95, wind_speed_10m: 15 } }),
    });
    const result = await fetchCurrentWeather(0, 0);
    expect(result.description).toBe('Trovoada');
    expect(result.emoji).toBe('⛈️');
  });

  it('retorna fallback para codigo WMO desconhecido', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true, json: async () => ({ current: { temperature_2m: 25, weather_code: 999, wind_speed_10m: 0 } }),
    });
    const result = await fetchCurrentWeather(0, 0);
    expect(result.description).toBe('Indisponível');
    expect(result.emoji).toBe('🌡️');
  });

  it('usa weather_code 0 como fallback se codigo nao existir', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true, json: async () => ({ current: { temperature_2m: 28, wind_speed_10m: 8 } }),
    });
    const result = await fetchCurrentWeather(0, 0);
    expect(result.description).toBe('Céu Limpo');
  });

  it('arredonda temperatura para inteiro', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true, json: async () => ({ current: { temperature_2m: 22.7, weather_code: 0, wind_speed_10m: 0 } }),
    });
    expect((await fetchCurrentWeather(0, 0)).temperature).toBe(23);
  });

  it('arredonda temperatura negativa corretamente', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true, json: async () => ({ current: { temperature_2m: -1.3, weather_code: 0, wind_speed_10m: 0 } }),
    });
    expect((await fetchCurrentWeather(0, 0)).temperature).toBe(-1);
  });

  it('retorna windSpeed corretamente', async () => {
    globalThis.fetch.mockResolvedValue({
      ok: true, json: async () => ({ current: { temperature_2m: 15, weather_code: 45, wind_speed_10m: 25 } }),
    });
    expect((await fetchCurrentWeather(0, 0)).windSpeed).toBe(25);
  });
});

describe('reverseGeocode', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ address: { city: 'São Paulo' } }),
    });
    resetAllCache();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('limita rajadas a 1 requisição por segundo no Nominatim', async () => {
    const first = reverseGeocode(-23.55, -46.63);
    const second = reverseGeocode(-23.56, -46.64);

    await vi.advanceTimersByTimeAsync(0);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1099);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    await Promise.all([first, second]);
  });

  it('deduplica chamadas simultâneas para a mesma coordenada', async () => {
    const first = reverseGeocode(-23.55, -46.63);
    const second = reverseGeocode(-23.55, -46.63);

    await vi.advanceTimersByTimeAsync(0);
    await Promise.all([first, second]);

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });
});
