import type { ComponentPropsWithoutRef, ReactNode } from "react";
import {
	Alert,
	Badge,
	Button,
	Checkbox,
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
	DialogTrigger,
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
	Input,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Switch,
	Tab,
	Tabs,
	TabsList,
	TabsPanel,
	Textarea,
	cx,
	fieldStyles,
} from "components";

export {
	Alert,
	Badge,
	Button,
	Checkbox,
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
	DialogTrigger,
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
	Input,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Switch,
	Tab,
	Tabs,
	TabsList,
	TabsPanel,
	Textarea,
	cx,
};

export interface PageHeaderProps {
	title: ReactNode;
	subtitle?: ReactNode;
	actions?: ReactNode;
	badge?: ReactNode;
}

export function PageHeader({ title, subtitle, actions, badge }: PageHeaderProps) {
	return (
		<header className="page-header">
			<div className="page-header-main">
				<div className="row" style={{ gap: 10 }}>
					<h1>{title}</h1>
					{badge}
				</div>
				{subtitle ? <p className="subtitle">{subtitle}</p> : null}
			</div>
			{actions ? <div className="page-header-actions">{actions}</div> : null}
		</header>
	);
}

export interface CardProps extends Omit<ComponentPropsWithoutRef<"section">, "title"> {
	title?: ReactNode;
	description?: ReactNode;
	actions?: ReactNode;
	compact?: boolean;
}

export function Card({
	title,
	description,
	actions,
	compact = false,
	className,
	children,
	...props
}: CardProps) {
	return (
		<section className={cx("card", compact && "card-compact", className)} {...props}>
			{title || description || actions ? (
				<div className="card-header">
					<div>
						{title ? <h2 className="card-title">{title}</h2> : null}
						{description ? <p className="card-desc">{description}</p> : null}
					</div>
					{actions ? <div className="row">{actions}</div> : null}
				</div>
			) : null}
			{children}
		</section>
	);
}

export interface NativeSelectProps extends ComponentPropsWithoutRef<"select"> {
	options?: Array<{ value: string; label: string }>;
}

/**
 * Native `<select>` styled with the monorepo `fieldStyles.control` tokens
 * for seamless React Router `<Form>` submissions alongside Base UI `<Select>`.
 */
export function NativeSelect({
	className,
	options,
	children,
	...props
}: NativeSelectProps) {
	return (
		<select className={cx(fieldStyles.control, "native-select", className)} {...props}>
			{options
				? options.map((opt) => (
						<option key={opt.value} value={opt.value}>
							{opt.label}
						</option>
					))
				: children}
		</select>
	);
}

export interface EmptyStateProps {
	title: string;
	description?: string;
	action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
	return (
		<div className="empty-state">
			<div className="empty-state-title">{title}</div>
			{description ? <p className="empty-state-desc">{description}</p> : null}
			{action ? <div style={{ marginTop: 12 }}>{action}</div> : null}
		</div>
	);
}

export interface StatusBannerProps {
	ok?: boolean;
	message?: string;
	error?: string;
}

export function StatusBanner({ ok, message, error }: StatusBannerProps) {
	if (error) {
		return (
			<Alert variant="danger" title="Error" className="status-alert">
				{error}
			</Alert>
		);
	}
	if (ok && message) {
		return (
			<Alert variant="success" className="status-alert">
				{message}
			</Alert>
		);
	}
	return null;
}
