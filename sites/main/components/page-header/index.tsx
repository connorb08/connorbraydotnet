import type { ReactNode } from "react";
import style from "./style.module.scss";

type PageHeaderProps = {
	/** Shell-style path shown above the title, e.g. `~/projects`. */
	path: string;
	title: ReactNode;
	description?: ReactNode;
	children?: ReactNode;
};

export function PageHeader({ path, title, description, children }: PageHeaderProps) {
	return (
		<header className={style.header}>
			<span className={style.header__path}>
				<span className={style.header__path__root}>{path.slice(0, 1)}</span>
				{path.slice(1)}
			</span>
			<h1 className={style.header__title}>{title}</h1>
			{description && <p className={style.header__description}>{description}</p>}
			{children && <div className={style.header__actions}>{children}</div>}
		</header>
	);
}
