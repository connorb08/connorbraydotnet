import {
	PiArrowUpRightBold,
	PiBrainBold,
	PiChatCircleTextBold,
	PiCpuBold,
	PiFlowArrowBold,
	PiKeyBold,
	PiPlugBold,
	PiPuzzlePieceBold,
	PiRobotBold,
	PiSparkleFill,
	PiWebhooksLogoBold,
} from "react-icons/pi";
import { Links, Meta, NavLink, Outlet, Scripts, ScrollRestoration } from "react-router";
import "./app.css";

export function Layout({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en">
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<title>AgentStack</title>
				<Meta />
				<Links />
			</head>
			<body>
				{children}
				<ScrollRestoration />
				<Scripts />
			</body>
		</html>
	);
}

interface NavItem {
	to: string;
	label: string;
	icon: React.ReactNode;
	end?: boolean;
}

const PRIMARY_NAV: NavItem[] = [
	{ to: "/", label: "Chat", icon: <PiChatCircleTextBold size={16} />, end: true },
];

const WORKSPACE_NAV: NavItem[] = [
	{ to: "/workspace/agents", label: "Agents", icon: <PiRobotBold size={16} /> },
	{ to: "/workspace/skills", label: "Skills", icon: <PiPuzzlePieceBold size={16} /> },
	{ to: "/workspace/workflows", label: "Workflows", icon: <PiFlowArrowBold size={16} /> },
	{ to: "/workspace/memory", label: "Persona & Memory", icon: <PiBrainBold size={16} /> },
];

const SETTINGS_NAV: NavItem[] = [
	{ to: "/providers", label: "Models", icon: <PiCpuBold size={16} /> },
	{ to: "/resources", label: "Tools & Access", icon: <PiPlugBold size={16} /> },
	{ to: "/secrets", label: "Secrets", icon: <PiKeyBold size={16} /> },
	{ to: "/io", label: "API & Webhooks", icon: <PiWebhooksLogoBold size={16} /> },
];

export default function App() {
	return (
		<div className="shell">
			<aside className="sidebar">
				<div className="brand">
					<div className="brand-mark">
						<PiSparkleFill size={15} />
					</div>
					<span className="brand-name">AgentStack</span>
				</div>

				<nav className="nav-section" aria-label="Main">
					{PRIMARY_NAV.map((item) => (
						<NavLink
							key={item.to}
							to={item.to}
							end={item.end}
							className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
						>
							<span className="nav-icon">{item.icon}</span>
							<span>{item.label}</span>
						</NavLink>
					))}
				</nav>

				<nav className="nav-section" aria-label="Workspace">
					<div className="nav-section-label">Workspace</div>
					{WORKSPACE_NAV.map((item) => (
						<NavLink
							key={item.to}
							to={item.to}
							className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
						>
							<span className="nav-icon">{item.icon}</span>
							<span>{item.label}</span>
						</NavLink>
					))}
				</nav>

				<nav className="nav-section nav-section-settings" aria-label="Settings">
					<div className="nav-section-label">Settings</div>
					{SETTINGS_NAV.map((item) => (
						<NavLink
							key={item.to}
							to={item.to}
							className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
						>
							<span className="nav-icon">{item.icon}</span>
							<span>{item.label}</span>
						</NavLink>
					))}
				</nav>

				<div className="sidebar-foot">
					<a
						className="foot-link"
						href="http://localhost:8080/dev-ui/"
						target="_blank"
						rel="noreferrer"
					>
						<span>ADK Dev UI</span>
						<PiArrowUpRightBold size={12} />
					</a>
					<a
						className="foot-link"
						href="http://localhost:15000/ui"
						target="_blank"
						rel="noreferrer"
					>
						<span>Gateway UI</span>
						<PiArrowUpRightBold size={12} />
					</a>
				</div>
			</aside>

			<main className="main">
				<Outlet />
			</main>
		</div>
	);
}
