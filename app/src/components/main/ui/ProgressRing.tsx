type ProgressRingProps = {
  value: number;
  label?: string;
  meta?: string;
  size?: number;
};

export function ProgressRing({ value, label = 'Progress', meta, size = 104 }: ProgressRingProps) {
  const normalized = Math.max(0, Math.min(100, value));
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (normalized / 100) * circumference;
  const showValue = normalized > 0;

  return (
    <div className="app-progress-ring" style={{ width: size, height: size }}>
      <svg aria-hidden="true" viewBox={`0 0 ${size} ${size}`}>
        <circle
          className="app-progress-ring__track"
          cx={size / 2}
          cy={size / 2}
          r={radius}
        />
        {showValue ? (
          <circle
            className="app-progress-ring__value"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            style={{
              strokeDasharray: circumference,
              strokeDashoffset: dashOffset,
            }}
          />
        ) : null}
      </svg>
      <div className="app-progress-ring__center">
        <strong>{Math.round(normalized)}%</strong>
        {label ? <span>{label}</span> : null}
        {meta ? <small>{meta}</small> : null}
      </div>
    </div>
  );
}
