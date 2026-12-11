(() => {
  'use strict';
  const normal = new Set([
    'normal', 'normal range', 'within', 'within range', 'in range',
    'within normal range', 'within reference range', 'within the reference range',
    'optimal', '正常', '正常范围', '正常范围内', '参考范围内'
  ]);
  const lowPostureRisk = new Set(['low', 'very low', 'low risk', 'very low risk', '低风险', '极低风险']);
  window.ResultRatingPolicy = {
    isNormal(project, rating) {
      if (typeof rating !== 'string') return false;
      const value = rating.trim().toLowerCase().replace(/\s+/g, ' ');
      return normal.has(value) || (project === 'posture' && lowPostureRisk.has(value));
    }
  };
})();
