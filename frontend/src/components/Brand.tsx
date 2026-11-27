import { Link } from "react-router-dom";

export function Brand() {
  return (
    <Link className="brand" to="/">
      <span className="brand-mark">R</span>
      <span>
        Retraction<span className="brand-light">Checker</span>
      </span>
    </Link>
  );
}
