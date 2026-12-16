
import { CircleUserRound } from "lucide-react";
import "../styles/userHeader.css";

type UserHeaderProps = {
  name: string;
};

export default function UserHeader({
  name,
}: UserHeaderProps) {
  return (
    <header className="user-header">
      <CircleUserRound
        size={42}
        color="#3670FF"
        strokeWidth={2.5}
      />

      <div className="user-header-text">
        <span>Hi,</span>
        <strong>{name}!</strong>
      </div>
    </header>
  );
}
