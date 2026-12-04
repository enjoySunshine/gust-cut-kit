"use strict";

const assert = require("assert");
const BiquadCoeffs = require("biquad-coeffs-webaudio");
const BiquadFilterKernel = require("./BiquadFilterKernel");
const { getFilterResponse } = require("../../utils/FilterUtils");

const NO_UPDATE = 0;
const COEFFICIENTS_UPDATED = 1;
const SAMPLE_ACCURATE = 2;

const BiquadFilterNodeDSP = {
  dspInit() {
    this._kernels = [];
    this._coefficients = [ 0, 0, 0, 0, 0 ];
    this._coefficientSequence = new Float64Array(this.blockSize * 5);
    this._hasCoefficients = false;
    this._prevType = this._type;
    this._prevFrequency = NaN;
    this._prevDetune = NaN;
    this._prevQ = NaN;
    this._prevGain = NaN;
  },

  dspUpdateKernel(numberOfChannels) {
    if (numberOfChannels < this._kernels.length) {
      this._kernels.splice(numberOfChannels);
    } else if (this._kernels.length < numberOfChannels) {
      while (numberOfChannels !== this._kernels.length) {
        this._kernels.push(new BiquadFilterKernel(this, this._kernels.length));
      }
      this._hasCoefficients = false;
    }

    assert(numberOfChannels === this._kernels.length);

    switch (numberOfChannels) {
    case 1:
      this.dspProcess = this.dspProcess1;
      break;
    case 2:
      this.dspProcess = this.dspProcess2;
      break;
    default:
      this.dspProcess = this.dspProcessN;
      break;
    }
  },

  dspProcess1() {
    const blockSize = this.blockSize;
    const inputs = this.inputs[0].bus.getChannelData();
    const outputs = this.outputs[0].bus.getMutableData();
    const status = this.dspUpdateCoefficients();
    const kernels = this._kernels;

    if (status === SAMPLE_ACCURATE) {
      kernels[0].processWithCoefficientSequence(inputs[0], outputs[0], blockSize, this._coefficientSequence);
    } else if (!this._hasCoefficients) {
      kernels[0].coefficients = this._coefficients;
      kernels[0].process(inputs[0], outputs[0], blockSize);
    } else if (status === COEFFICIENTS_UPDATED) {
      kernels[0].processWithCoefficients(inputs[0], outputs[0], blockSize, this._coefficients);
    } else {
      kernels[0].process(inputs[0], outputs[0], blockSize);
    }

    this._hasCoefficients = true;
  },

  dspProcess2() {
    const blockSize = this.blockSize;
    const inputs = this.inputs[0].bus.getChannelData();
    const outputs = this.outputs[0].bus.getMutableData();
    const status = this.dspUpdateCoefficients();
    const kernels = this._kernels;

    for (let i = 0; i < 2; i++) {
      if (status === SAMPLE_ACCURATE) {
        kernels[i].processWithCoefficientSequence(inputs[i], outputs[i], blockSize, this._coefficientSequence);
      } else if (!this._hasCoefficients) {
        kernels[i].coefficients = this._coefficients;
        kernels[i].process(inputs[i], outputs[i], blockSize);
      } else if (status === COEFFICIENTS_UPDATED) {
        kernels[i].processWithCoefficients(inputs[i], outputs[i], blockSize, this._coefficients);
      } else {
        kernels[i].process(inputs[i], outputs[i], blockSize);
      }
    }

    this._hasCoefficients = true;
  },

  dspProcessN() {
    const blockSize = this.blockSize;
    const inputs = this.inputs[0].bus.getChannelData();
    const outputs = this.outputs[0].bus.getMutableData();
    const status = this.dspUpdateCoefficients();
    const kernels = this._kernels;

    for (let i = 0, imax = kernels.length; i < imax; i++) {
      if (status === SAMPLE_ACCURATE) {
        kernels[i].processWithCoefficientSequence(inputs[i], outputs[i], blockSize, this._coefficientSequence);
      } else if (!this._hasCoefficients) {
        kernels[i].coefficients = this._coefficients;
        kernels[i].process(inputs[i], outputs[i], blockSize);
      } else if (status === COEFFICIENTS_UPDATED) {
        kernels[i].processWithCoefficients(inputs[i], outputs[i], blockSize, this._coefficients);
      } else {
        kernels[i].process(inputs[i], outputs[i], blockSize);
      }
    }

    this._hasCoefficients = true;
  },

  dspUpdateCoefficients() {
    const frequencyValues = this._frequency.getSampleAccurateValues();
    const detuneValues = this._detune.getSampleAccurateValues();
    const QValues = this._Q.getSampleAccurateValues();
    const gainValues = this._gain.getSampleAccurateValues();
    const isSampleAccurate = this._frequency.hasSampleAccurateValues() ||
      this._detune.hasSampleAccurateValues() ||
      this._Q.hasSampleAccurateValues() ||
      this._gain.hasSampleAccurateValues();

    if (!isSampleAccurate) {
      const frequency = frequencyValues[0];
      const detune = detuneValues[0];
      const Q = QValues[0];
      const gain = gainValues[0];

      if (this._prevType === this._type && frequency === this._prevFrequency && detune === this._prevDetune && Q === this._prevQ && gain === this._prevGain) {
        return NO_UPDATE;
      }

      this._coefficients = this.dspComputeCoefficients(frequency, detune, Q, gain);
      this._prevType = this._type;
      this._prevFrequency = frequency;
      this._prevDetune = detune;
      this._prevQ = Q;
      this._prevGain = gain;

      return COEFFICIENTS_UPDATED;
    }

    // 参数在块内变化时，按采样逐个生成系数，使变化正好从对应的采样开始
    const blockSize = this.blockSize;
    const sequence = this._coefficientSequence;
    const type = this._type;
    let frequency = this._prevFrequency;
    let detune = this._prevDetune;
    let Q = this._prevQ;
    let gain = this._prevGain;
    let coefficients = this._coefficients;

    for (let i = 0; i < blockSize; i++) {
      const nextFrequency = frequencyValues[i];
      const nextDetune = detuneValues[i];
      const nextQ = QValues[i];
      const nextGain = gainValues[i];

      if (this._prevType !== type || nextFrequency !== frequency || nextDetune !== detune || nextQ !== Q || nextGain !== gain) {
        frequency = nextFrequency;
        detune = nextDetune;
        Q = nextQ;
        gain = nextGain;
        coefficients = this.dspComputeCoefficients(frequency, detune, Q, gain);
      }

      const j = i * 5;

      sequence[j] = coefficients[0];
      sequence[j + 1] = coefficients[1];
      sequence[j + 2] = coefficients[2];
      sequence[j + 3] = coefficients[3];
      sequence[j + 4] = coefficients[4];
    }

    this._coefficients = coefficients;
    this._prevType = type;
    this._prevFrequency = frequency;
    this._prevDetune = detune;
    this._prevQ = Q;
    this._prevGain = gain;

    return SAMPLE_ACCURATE;
  },

  dspComputeCoefficients(frequency, detune, Q, gain) {
    const normalizedFrequency = (frequency / this.sampleRate) * Math.pow(2, detune / 1200);

    return BiquadCoeffs[this._type](normalizedFrequency, Q, gain);
  },

  dspGetFrequencyResponse(frequencyHz, magResponse, phaseResponse) {
    const frequency = this._frequency.getValue();
    const detune = this._detune.getValue();
    const Q = this._Q.getValue();
    const gain = this._gain.getValue();
    const normalizedFrequency = (frequency / this.sampleRate) * Math.pow(2, detune / 1200);
    const coefficients = BiquadCoeffs[this._type](normalizedFrequency, Q, gain);

    const b = [ coefficients[0], coefficients[1], coefficients[2] ];
    const a = [ 1, coefficients[3], coefficients[4] ];

    getFilterResponse(b, a, frequencyHz, magResponse, phaseResponse, this.sampleRate);
  }
};


module.exports = BiquadFilterNodeDSP;
