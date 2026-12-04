import type { ReactNode } from "react";
import { Image } from "#components/image/index";
import style from "./style.module.scss";

type EntryProps = {
	/** Square logo image; falls back to the first letter of the heading. */
	logo?: string;
	heading: string;
	/** Small facts under the heading: company, location, dates… Empty items are skipped. */
	meta: { icon: ReactNode; text?: string }[];
	bullets?: readonly string[];
};

/** One row in a résumé section (a job, a degree, a role). */
export function Entry({ logo, heading, meta, bullets }: EntryProps) {
	return (
		<article className={style.entry}>
			{logo ? (
				<Image
					className={style.entry__logo}
					src={logo}
					alt=""
					width={44}
					height={44}
					fit="cover"
				/>
			) : (
				<span className={style.entry__logo} aria-hidden>
					{heading.charAt(0)}
				</span>
			)}
			<div className={style.entry__body}>
				<h3 className={style.entry__heading}>{heading}</h3>
				<ul className={style.entry__meta}>
					{meta
						.filter((item) => item.text)
						.map((item) => (
							<li key={item.text}>
								{item.icon}
								{item.text}
							</li>
						))}
				</ul>
				{bullets && bullets.length > 0 && (
					<ul className={style.entry__bullets}>
						{bullets.map((bullet) => (
							<li key={bullet}>{bullet}</li>
						))}
					</ul>
				)}
			</div>
		</article>
	);
}

/** Placeholder with the same footprint as an Entry, shown while the résumé loads. */
export function EntrySkeleton() {
	return (
		<div className={style.entry} aria-busy="true">
			<span className={`${style.entry__logo} ${style.skeleton}`} />
			<div className={style.entry__body}>
				<span className={`${style.skeleton} ${style.skeleton__line}`} />
				<span
					className={`${style.skeleton} ${style.skeleton__line} ${style.skeleton__short}`}
				/>
			</div>
		</div>
	);
}

export function dateRange(startDate?: string, endDate?: string) {
	if (!endDate) {
		return undefined;
	}
	return startDate ? `${startDate} – ${endDate}` : endDate;
}
