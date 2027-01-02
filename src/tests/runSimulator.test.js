import { describe, it, expect } from 'vitest';
import {
  createInitialRunState,
  tickRunSimulation,
  tickGpsRun,
  processGpsUpdate,
} from '../services/runEngine';
import {
  estimateHeartRate,
  estimateCadence,
  smoothRollingPaces,
} from '../services/physioEstimation';

describe('createInitialRunState', () => {
  it('cria o estado inicial com GPS real como padrão', () => {
    const state = createInitialRunState();
    expect(state.targetDistanceKm).toBe(2.1);
    expect(state.targetDurationSeconds).toBe(12 * 60);
    expect(state.elapsedSeconds).toBe(0);
    expect(state.currentDistanceKm).toBe(0);
    expect(state.status).toBe('idle');
    expect(state.routePoints).toEqual([]);
    expect(state.splits).toEqual([]);
    expect(state.heartRateHistory).toEqual([]);
    expect(state.mode).toBe('gps');
    expect(state.displayPosition).toBeNull();
  });

  it('aceita parâmetros customizados', () => {
    const state = createInitialRunState(10, 50, 'gps');
    expect(state.targetDistanceKm).toBe(10);
    expect(state.targetDurationSeconds).toBe(3000);
    expect(state.mode).toBe('gps');
  });

  it('garante duração mínima de 60 segundos', () => {
    const state = createInitialRunState(5, 0, 'gps');
    expect(state.targetDurationSeconds).toBe(60);
  });

  it('garante duração mínima mesmo para valores negativos', () => {
    const state = createInitialRunState(5, -10, 'gps');
    expect(state.targetDurationSeconds).toBe(60);
  });

  it('inicia sem FC nem cadência falsas e com ritmos zerados', () => {
    const state = createInitialRunState(5, 30, 'gps');
    expect(state.heartRateBpm).toBe(0);
    expect(state.cadenceSpm).toBe(0);
    expect(state.currentPaceMinKm).toBe(0);
    expect(state.avgPaceMinKm).toBe(0);
    expect(state.speedKmh).toBe(0);
    expect(state.isStationary).toBe(true);
  });

  it('inicializa campos de rastreamento', () => {
    const state = createInitialRunState(5, 30, 'gps');
    expect(state.bluetoothHrConnected).toBe(false);
    expect(state.lastPosition).toBeNull();
    expect(state.displayPosition).toBeNull();
    expect(state.gpsAccuracy).toBeNull();
    expect(state.gpsDegraded).toBe(false);
  });

  it('calcula targetPaceMinKm corretamente', () => {
    const state = createInitialRunState(10, 50, 'gps');
    expect(state.targetPaceMinKm).toBe(5);
  });
});

describe('tickRunSimulation (legado desativado — sem dados falsos)', () => {
  it('não gera distância, rota nem FC falsa', () => {
    let state = { ...createInitialRunState(5, 30, 'gps'), status: 'running' };
    for (let i = 0; i < 60; i++) {
      state = tickRunSimulation(state, 1);
    }
    expect(state.currentDistanceKm).toBe(0);
    expect(state.routePoints).toEqual([]);
    expect(state.heartRateBpm).toBe(0);
    expect(state.cadenceSpm).toBe(0);
    expect(state.heartRateHistory).toEqual([]);
  });

  it('não altera estado quando não está running', () => {
    const idle = createInitialRunState(5, 30, 'gps');
    expect(tickRunSimulation(idle, 1)).toEqual(idle);
    const paused = { ...idle, status: 'paused' };
    expect(tickRunSimulation(paused, 1)).toEqual(paused);
    const completed = { ...idle, status: 'completed' };
    expect(tickRunSimulation(completed, 1)).toEqual(completed);
  });
});

describe('tickGpsRun', () => {
  it('não altera distância (vem do GPS)', () => {
    const state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      currentDistanceKm: 1.5,
    };
    const next = tickGpsRun(state, 1);
    expect(next.currentDistanceKm).toBe(1.5);
    expect(next.elapsedSeconds).toBe(1);
  });

  it('atualiza avgPaceMinKm baseado na distância fornecida pelo GPS', () => {
    const state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      currentDistanceKm: 1,
      elapsedSeconds: 299,
      movingSeconds: 300,
    };
    const next = tickGpsRun(state, 1);
    expect(next.avgPaceMinKm).toBeCloseTo(5, 1);
  });

  it('não fabrica FC nem cadência sem cinta Bluetooth conectada', () => {
    const state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      speedKmh: 12,
      lastMovementTs: Date.now(),
      isStationary: false,
      elapsedSeconds: 60,
      movingSeconds: 60,
    };
    const next = tickGpsRun(state, 1);
    expect(next.heartRateBpm).toBe(0);
    expect(next.cadenceSpm).toBe(0);
    expect(next.heartRateHistory).toEqual([]);
  });

  it('registra FC real quando bluetoothHrConnected é true', () => {
    const state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      bluetoothHrConnected: true,
      heartRateBpm: 152,
      elapsedSeconds: 10,
    };
    const next = tickGpsRun(state, 1);
    expect(next.heartRateBpm).toBe(152);
    expect(next.heartRateHistory.length).toBe(1);
    expect(next.heartRateHistory[0].bpm).toBe(152);
  });

  it('não completa corrida apenas por tempo (depende da distância GPS)', () => {
    const state = {
      ...createInitialRunState(5, 1, 'gps'),
      status: 'running',
      elapsedSeconds: 500,
    };
    expect(tickGpsRun(state, 1).status).toBe('running');
  });

  it('parado: tempo corre, mas movimento, ritmo, velocidade e calorias não', () => {
    let state = { ...createInitialRunState(5, 30, 'gps'), status: 'running' };
    for (let i = 0; i < 60; i++) {
      state = tickGpsRun(state, 1, i * 1000);
    }
    expect(state.elapsedSeconds).toBe(60);
    expect(state.movingSeconds).toBe(0);
    expect(state.currentDistanceKm).toBe(0);
    expect(state.avgPaceMinKm).toBe(0);
    expect(state.speedKmh).toBe(0);
    expect(state.calories).toBe(0);
    expect(state.heartRateBpm).toBe(0);
    expect(state.cadenceSpm).toBe(0);
    expect(state.isStationary).toBe(true);
  });

  it('volta a marcar parado quando o movimento cessa por mais de 15 s', () => {
    const state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      lastMovementTs: 10000,
      isStationary: false,
      speedKmh: 10,
      currentPaceMinKm: 6,
    };
    const stillMoving = tickGpsRun(state, 1, 20000);
    expect(stillMoving.isStationary).toBe(false);

    const stopped = tickGpsRun(state, 1, 26000);
    expect(stopped.isStationary).toBe(true);
    expect(stopped.speedKmh).toBe(0);
    expect(stopped.currentPaceMinKm).toBe(0);
  });
});

describe('processGpsUpdate', () => {
  function feedMovement(state, {
    startLat = -23.587,
    startLon = -46.657,
    steps = 12,
    startTs = 1000,
    stepLat = 0.000027,
    accuracy = 8,
    speed = 3,
  } = {}) {
    let current = state;
    for (let i = 0; i < steps; i++) {
      current = processGpsUpdate(
        current,
        startLat + i * stepLat,
        startLon,
        accuracy,
        startTs + i * 1000,
        speed
      ) ?? current;
    }
    return current;
  }

  function anchoredGpsState(overrides = {}) {
    return {
      ...createInitialRunState(10, 60, 'gps'),
      status: 'running',
      lastPosition: { lat: -23.587, lon: -46.657 },
      lastGpsTimestamp: 0,
      gpsFixCount: 3,
      ...overrides,
    };
  }

  it('retorna null se não estiver running', () => {
    const state = { ...createInitialRunState(5, 30, 'gps'), status: 'paused' };
    expect(processGpsUpdate(state, -23.5, -46.6, 10, 50000)).toBeNull();
  });

  it('atualiza displayPosition ao vivo mesmo durante aquecimento e precisão moderada', () => {
    const initial = { ...createInitialRunState(5, 30, 'gps'), status: 'running' };
    const afterWarmupFix = processGpsUpdate(initial, -15.79, -47.88, 18, 1000, 0);
    expect(afterWarmupFix.displayPosition).toEqual({ lat: -15.79, lon: -47.88, accuracy: 18 });
    expect(afterWarmupFix.currentDistanceKm).toBe(0);

    const afterModerate = processGpsUpdate(afterWarmupFix, -15.7901, -47.8801, 35, 2000, 0);
    expect(afterModerate.displayPosition).toEqual({ lat: -15.7901, lon: -47.8801, accuracy: 35 });
    expect(afterModerate.currentDistanceKm).toBe(0);
  });

  it('atualiza distância com Haversine após movimento sustentado', () => {
    const result = feedMovement(anchoredGpsState());
    expect(result.currentDistanceKm).toBeGreaterThan(0);
    expect(result.routePoints.length).toBeGreaterThanOrEqual(1);
  });

  it('atualiza currentPaceMinKm baseado em deslocamento sustentado', () => {
    const state = anchoredGpsState({ elapsedSeconds: 100, currentPaceMinKm: 6.0 });
    const result = feedMovement(state);
    expect(result.currentPaceMinKm).toBeGreaterThan(0);
  });

  it('filtra pulos de distância implausíveis ou sem movimento sustentado', () => {
    const result = processGpsUpdate(anchoredGpsState(), -22.0, -46.0, 10, 1000);
    expect(result.currentDistanceKm).toBe(0);
  });

  it('marca status completed ao atingir targetDistanceKm', () => {
    const state = anchoredGpsState({ targetDistanceKm: 0.5, currentDistanceKm: 0.49 });
    const result = feedMovement(state, { steps: 14 });
    expect(result.status).toBe('completed');
    expect(result.progressPercent).toBe(100);
  });

  it('atualiza gpsAccuracy', () => {
    const state = anchoredGpsState({ lastGpsTimestamp: 10000 });
    const result = processGpsUpdate(state, -23.586, -46.657, 5, 20000);
    expect(result.gpsAccuracy).toBe(5);
  });

  it('cria splits baseados na distância real do GPS', () => {
    const state = anchoredGpsState({
      currentDistanceKm: 0.95,
      elapsedSeconds: 320,
      movingSeconds: 320,
    });
    const result = feedMovement(state, { steps: 30 });
    expect(result.splits.length).toBeGreaterThanOrEqual(1);
    expect(result.splits[0].km).toBe(1);
  });
});

describe('processGpsUpdate - filtros de GPS parado (regressão do bug real)', () => {
  it('não acumula distância com jitter de GPS estando parado', () => {
    const baseLat = -5.5264;
    const baseLon = -47.4917;
    let state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      startedAt: 0,
    };

    for (let i = 0; i < 900; i++) {
      const jitterLat = Math.sin(i * 1.7) * 0.0001;
      const jitterLon = Math.cos(i * 2.3) * 0.0001;
      const updated = processGpsUpdate(
        state,
        baseLat + jitterLat,
        baseLon + jitterLon,
        12,
        i * 1000,
        0.2
      );
      state = updated ?? state;
      state = tickGpsRun(state, 1, i * 1000);
    }

    expect(state.currentDistanceKm).toBe(0);
    expect(state.movingSeconds).toBe(0);
    expect(state.calories).toBe(0);
    expect(state.avgPaceMinKm).toBe(0);
    expect(state.cadenceSpm).toBe(0);
    expect(state.isStationary).toBe(true);
    expect(state.routePoints.length).toBeLessThanOrEqual(1);
  });

  it('não depende do Doppler para vetar jitter: sem speed também fica zerado parado', () => {
    const baseLat = -5.5264;
    const baseLon = -47.4917;
    let state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      startedAt: 0,
    };

    for (let i = 0; i < 900; i++) {
      const jitterLat = Math.sin(i * 1.7) * 0.0001;
      const jitterLon = Math.cos(i * 2.3) * 0.0001;
      const updated = processGpsUpdate(
        state,
        baseLat + jitterLat,
        baseLon + jitterLon,
        12,
        i * 1000,
        null
      );
      state = updated ?? state;
      state = tickGpsRun(state, 1, i * 1000);
    }

    expect(state.currentDistanceKm).toBe(0);
    expect(state.movingSeconds).toBe(0);
    expect(state.routePoints.length).toBeLessThanOrEqual(1);
  });

  it('acumula distância normalmente quando há corrida de verdade (sem FC/cadência falsa)', () => {
    let state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      startedAt: 0,
    };

    for (let i = 0; i < 120; i++) {
      const updated = processGpsUpdate(
        state,
        -5.5264 + i * 0.000027,
        -47.4917,
        8,
        i * 1000,
        null
      );
      state = updated ?? state;
      state = tickGpsRun(state, 1, i * 1000);
    }

    expect(state.currentDistanceKm).toBeGreaterThan(0.3);
    expect(state.currentDistanceKm).toBeLessThan(0.45);
    expect(state.isStationary).toBe(false);
    expect(state.movingSeconds).toBeGreaterThan(100);
    expect(state.avgPaceMinKm).toBeGreaterThan(4);
    expect(state.avgPaceMinKm).toBeLessThan(8);
    expect(state.heartRateBpm).toBe(0);
    expect(state.cadenceSpm).toBe(0);
    expect(state.calories).toBeGreaterThan(0);
  });

  it('ao parar e retomar, distância e tempo em movimento continuam alinhados', () => {
    const baseLat = -5.5264;
    const baseLon = -47.4917;
    const stepLat = 0.000027;
    const latAt = (index) => baseLat + index * stepLat;
    let state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      startedAt: 0,
    };

    const feed = (index, latitude, speed) => {
      const updated = processGpsUpdate(state, latitude, baseLon, 8, index * 1000, speed);
      state = updated ?? state;
      state = tickGpsRun(state, 1, index * 1000);
    };

    for (let i = 0; i < 60; i++) feed(i, latAt(i), null);
    expect(state.currentDistanceKm).toBeGreaterThan(0);

    for (let i = 60; i < 120; i++) feed(i, latAt(59), 0);
    const distanceAtStopEnd = state.currentDistanceKm;
    const movingAtStopEnd = state.movingSeconds;

    for (let i = 120; i < 160; i++) feed(i, latAt(i - 60), null);

    const addedMeters = (state.currentDistanceKm - distanceAtStopEnd) * 1000;
    const addedMovingSeconds = state.movingSeconds - movingAtStopEnd;

    expect(addedMovingSeconds).toBeGreaterThan(10);
    expect(addedMeters / addedMovingSeconds).toBeGreaterThan(2);
    expect(addedMeters / addedMovingSeconds).toBeLessThan(4);
    expect(state.elapsedSeconds).toBe(160);
    expect(state.movingSeconds).toBeLessThan(110);
  });

  it('registra distância com fixes precisos espaçados a cada 6 segundos', () => {
    let state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      startedAt: 0,
    };

    for (let i = 0; i < 20; i++) {
      const updated = processGpsUpdate(
        state,
        -5.5264 + i * 0.000162,
        -47.4917,
        8,
        i * 6000,
        null
      );
      state = updated ?? state;
      state = tickGpsRun(state, 6, i * 6000);
    }

    expect(state.currentDistanceKm).toBeGreaterThan(0.2);
    expect(state.movingSeconds).toBeGreaterThan(0);
  });

  it('não soma uma parada curta ao tempo em movimento da retomada', () => {
    const baseLat = -5.5264;
    const baseLon = -47.4917;
    const stepLat = 0.000027;
    const latAt = (index) => baseLat + index * stepLat;
    let state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      startedAt: 0,
    };

    const feed = (index, latitude, speed) => {
      const updated = processGpsUpdate(state, latitude, baseLon, 8, index * 1000, speed);
      state = updated ?? state;
      state = tickGpsRun(state, 1, index * 1000);
    };

    for (let i = 0; i < 60; i++) feed(i, latAt(i), null);
    for (let i = 60; i < 70; i++) feed(i, latAt(59), 0);
    const distanceAtStopEnd = state.currentDistanceKm;
    const movingAtStopEnd = state.movingSeconds;
    for (let i = 70; i < 110; i++) feed(i, latAt(i - 10), null);

    const addedMeters = (state.currentDistanceKm - distanceAtStopEnd) * 1000;
    const addedMovingSeconds = state.movingSeconds - movingAtStopEnd;
    expect(addedMovingSeconds).toBeGreaterThan(10);
    expect(addedMeters / addedMovingSeconds).toBeGreaterThan(2);
    expect(addedMeters / addedMovingSeconds).toBeLessThan(4);
  });

  it('preserva metros reais e desconta parada curta com GPS preciso', () => {
    const baseLat = -5.5264;
    const baseLon = -47.4917;
    const stepLat = 0.000045;
    const latAt = (index) => baseLat + index * stepLat;
    let state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      startedAt: 0,
    };

    const feed = (index, latitude, speed) => {
      state = processGpsUpdate(state, latitude, baseLon, 3, index * 1000, speed) ?? state;
      state = tickGpsRun(state, 1, index * 1000);
    };

    for (let i = 0; i < 60; i++) feed(i, latAt(i), null);
    for (let i = 60; i < 70; i++) feed(i, latAt(59), 0);
    const distanceAtStopEnd = state.currentDistanceKm;
    const movingAtStopEnd = state.movingSeconds;
    for (let i = 70; i < 110; i++) feed(i, latAt(i - 10), null);

    const addedMeters = (state.currentDistanceKm - distanceAtStopEnd) * 1000;
    const addedMovingSeconds = state.movingSeconds - movingAtStopEnd;
    expect(distanceAtStopEnd).toBeGreaterThan(0.28);
    expect(state.currentDistanceKm).toBeGreaterThan(0.47);
    expect(addedMovingSeconds).toBeGreaterThan(35);
    expect(addedMovingSeconds).toBeLessThan(42);
    expect(addedMeters / addedMovingSeconds).toBeGreaterThan(4);
    expect(addedMeters / addedMovingSeconds).toBeLessThan(6);
  });

  it('não desconta latência de aceite como parada em movimento contínuo', () => {
    let state = {
      ...createInitialRunState(10, 60, 'gps'),
      status: 'running',
      startedAt: 0,
    };

    for (let i = 0; i < 80; i++) {
      state = processGpsUpdate(state, -5.5264 + i * 0.000018, -47.4917, 15, i * 1000, null) ?? state;
      state = tickGpsRun(state, 1, i * 1000);
    }

    const speedMps = (state.currentDistanceKm * 1000) / state.movingSeconds;
    expect(state.movingSeconds).toBeGreaterThan(65);
    expect(speedMps).toBeGreaterThan(1.7);
    expect(speedMps).toBeLessThan(2.3);
  });

  it('não aceita deriva direcional quando o Doppler informa parada', () => {
    const baseLat = -5.5264;
    const baseLon = -47.4917;
    const stepLat = 0.000045;
    const latAt = (index) => baseLat + index * stepLat;
    let state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      startedAt: 0,
    };

    const feed = (index, latitude, speed) => {
      state = processGpsUpdate(state, latitude, baseLon, 3, index * 1000, speed) ?? state;
      state = tickGpsRun(state, 1, index * 1000);
    };

    for (let i = 0; i < 60; i++) feed(i, latAt(i), null);
    const distanceBeforeDrift = state.currentDistanceKm;
    for (let i = 60; i < 70; i++) {
      feed(i, latAt(59) + (i - 59) * 0.000009, 0);
    }

    expect(state.currentDistanceKm).toBe(distanceBeforeDrift);
  });

  it('mede a velocidade desde a âncora, não desde o último fix descartado', () => {
    let state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      lastPosition: { lat: -5.5264, lon: -47.4917 },
      lastGpsTimestamp: 0,
      gpsFixCount: 5,
    };

    for (let i = 1; i <= 12; i++) {
      state = processGpsUpdate(state, -5.5264 + i * 0.000025, -47.4917, 6, i * 1000);
    }

    expect(state.speedKmh).toBeGreaterThan(7);
    expect(state.speedKmh).toBeLessThan(14);
  });

  it('ignora fixes com precisão pior que 25 m para a distância', () => {
    const state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      lastPosition: { lat: -23.587, lon: -46.657 },
      lastGpsTimestamp: 0,
      gpsFixCount: 5,
    };
    const result = processGpsUpdate(state, -23.586, -46.657, 40, 60000);
    expect(result.currentDistanceKm).toBe(0);
    expect(result.gpsAccuracy).toBe(40);
  });

  it('os primeiros fixes apenas ancoram a posição (aquecimento)', () => {
    let state = { ...createInitialRunState(5, 30, 'gps'), status: 'running' };
    state = processGpsUpdate(state, -23.587, -46.657, 6, 1000, 3);
    expect(state.currentDistanceKm).toBe(0);
    expect(state.lastPosition).toEqual({ lat: -23.587, lon: -46.657 });

    state = processGpsUpdate(state, -23.5865, -46.657, 6, 2000, 3);
    expect(state.currentDistanceKm).toBe(0);
  });

  it('a velocidade Doppler do aparelho veta deslocamentos de quem está parado', () => {
    const state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running',
      lastPosition: { lat: -23.587, lon: -46.657 },
      lastGpsTimestamp: 0,
      gpsFixCount: 5,
    };
    const result = processGpsUpdate(state, -23.5865, -46.657, 8, 60000, 0.1);
    expect(result.currentDistanceKm).toBe(0);
  });

  it('não limita a distância à meta quando o corredor ultrapassa o alvo', () => {
    const state = {
      ...createInitialRunState(0.5, 5, 'gps'),
      status: 'running',
      currentDistanceKm: 0.49,
      lastPosition: { lat: -23.587, lon: -46.657 },
      lastGpsTimestamp: 0,
      gpsFixCount: 5,
    };
    let result = state;
    for (let i = 1; i <= 12; i++) {
      result = processGpsUpdate(result, -23.587 + i * 0.000027, -46.657, 8, i * 1000, 3) ?? result;
    }
    expect(result.currentDistanceKm).toBeGreaterThan(0.5);
    expect(result.status).toBe('completed');
  });

  it('não modifica o objeto de estado original (imutabilidade)', () => {
    const state = { ...createInitialRunState(2.1, 12, 'gps'), status: 'running' };
    const snapshot = JSON.parse(JSON.stringify(state));
    processGpsUpdate(state, -23.587, -46.657, 8, 1000, 3);
    expect(state).toEqual(snapshot);
  });
});

describe('physioEstimation', () => {
  it('estimateHeartRate retorna valores entre restingHr e maxHr', () => {
    [4, 8, 12, 16, 20].forEach((speed) => {
      const hr = estimateHeartRate(speed, 5);
      expect(hr).toBeGreaterThanOrEqual(60);
      expect(hr).toBeLessThanOrEqual(190);
    });
  });

  it('estimateCadence é zero parado e cresce com a velocidade', () => {
    expect(estimateCadence(0)).toBe(0);
    expect(estimateCadence(1)).toBe(0);
    expect(estimateCadence(4)).toBeGreaterThan(0);
    expect(estimateCadence(14)).toBeGreaterThan(estimateCadence(6));
  });

  it('smoothRollingPaces com array vazio retorna 0', () => {
    expect(smoothRollingPaces([])).toBe(0);
  });

  it('smoothRollingPaces retorna média correta', () => {
    expect(smoothRollingPaces([5, 6, 7])).toBeCloseTo(6, 5);
  });
});
