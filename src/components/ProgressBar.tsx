interface Props {
  solved: number;
  attempted: number;
  total: number;
  color?: string;
}

/** Solved fills solid; attempted fills translucent behind it. */
export default function ProgressBar({ solved, attempted, total, color = "#10b981" }: Props) {
  const pct = (n: number) => (total === 0 ? 0 : (n / total) * 100);
  return (
    <div className="progress" title={`${solved} solved, ${attempted} attempted, ${total} total`}>
      <div className="progress-attempted" style={{ width: `${pct(solved + attempted)}%`, background: color }} />
      <div className="progress-solved" style={{ width: `${pct(solved)}%`, background: color }} />
    </div>
  );
}
