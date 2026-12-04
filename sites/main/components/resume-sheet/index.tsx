import type { Resume } from "schemas";
import style from "./style.module.scss";
import { useLayoutEffect, useRef, useState } from "react";
import { resumeData } from "schemas/resume/data";

/** A US letter page at 96 CSS px per inch: the size the résumé is laid out at. */
const PAGE_WIDTH = 816;
/** Matches the frame's CSS max width (30rem), so the server render is already right. */
const DEFAULT_SCALE = 480 / PAGE_WIDTH;

type Section = Resume["sections"][number];

/** Bulleted list shared by every section entry. */
function Bullets({ items }: { items: string[] }) {
	return (
		<div className={style.item__content}>
			<ul>
				{items.map((bullet) => (
					<li key={bullet}>{bullet}</li>
				))}
			</ul>
		</div>
	);
}

function SectionBlock({ section }: { section: Section }) {
	return (
		<div className={style.section}>
			<h2 className={style.section__heading}>{section.title}</h2>
			{section.items.map((item, index) => {
				if ("company" in item) {
					return (
						<div className={style.item} key={index}>
							<div className={style.item__heading}>
								<h3>{item.company}</h3>
								<p className={style.item__location}>{item.location}</p>
							</div>
							<div className={style.item__subheading}>
								<p>{item.title}</p>
								<p>{`${item.startDate} – ${item.endDate}`}</p>
							</div>
							<Bullets items={item.about} />
						</div>
					);
				}
				if ("school" in item) {
					return (
						<div className={style.item} key={index}>
							<div className={style.item__heading}>
								<h3>{item.school}</h3>
								<p className={style.item__location}>{item.location}</p>
							</div>
							<div className={style.item__subheading}>
								<p>{item.degree}</p>
								<p>{item.endDate}</p>
							</div>
							<Bullets items={item.about} />
						</div>
					);
				}
				return (
					<div className={style.item} key={index}>
						<div className={style.item__heading}>
							<h3>{item.name}</h3>
						</div>
						<div className={style.item__subheading}>
							<p>{item.description}</p>
						</div>
						<Bullets items={item.about} />
					</div>
				);
			})}
		</div>
	);
}

/**
 * The résumé rendered natively as a sheet of letter paper. It is laid out at true size
 * (8.5in × 11in) exactly like sites/resume, then scaled down as a whole with a transform, so the
 * preview is an exact miniature (text metrics don't drift the way small font sizes do) and its
 * text stays real, selectable HTML.
 */
export function ResumeSheet({ resume = resumeData }: { resume?: Resume }) {
	const frameRef = useRef<HTMLDivElement>(null);
	const [scale, setScale] = useState(DEFAULT_SCALE);

	useLayoutEffect(() => {
		const frame = frameRef.current;
		if (!frame) {
			return undefined;
		}
		const observer = new ResizeObserver(([entry]) => {
			if (entry) {
				setScale(entry.contentRect.width / PAGE_WIDTH);
			}
		});
		observer.observe(frame);
		return () => observer.disconnect();
	}, []);

	const { order } = resume.options;
	// Sections in the configured order, then any the order doesn't mention.
	const sections = [
		...order.flatMap((title) =>
			resume.sections.filter((section) => section.title === title),
		),
		...resume.sections.filter((section) => !order.includes(section.title)),
	];

	return (
		<div className={style.frame} ref={frameRef}>
			<div className={style.page} style={{ transform: `scale(${scale})` }}>
				<header className={style.header}>
					<h1 className={style.header__title}>{resume.about.name}</h1>
					<p className={style.header__subtitle}>
						{`${resume.about.phoneNumber} | ${resume.about.emailAddress} | ${resume.about.location}`}
					</p>
				</header>

				{resume.about.summary !== undefined && (
					<div className={style.section}>
						<h2 className={style.section__heading}>Summary</h2>
						<p className={style.section__content}>{resume.about.summary}</p>
					</div>
				)}

				<div className={style.section}>
					<h2 className={style.section__heading}>Skills</h2>
					<ul className={style.item}>
						{resume.skills.map((skill) => (
							<li key={skill.skillName}>
								<p>
									<span className={style.bold}>{skill.skillName}: </span>
									{skill.skillList.join(", ")}
								</p>
							</li>
						))}
					</ul>
				</div>

				{sections.map((section) => (
					<SectionBlock key={section.title} section={section} />
				))}

				<footer className={style.footer}>
					<h2 className={style.section__heading}>Links</h2>
					<ul className={style.footer__list}>
						<li>
							<b className={style.bold}>Website: </b>
							<a href="https://connorbray.net">connorbray.net</a>
						</li>
						<li>
							<b className={style.bold}>GitHub: </b>
							<a href="https://github.com/connorb08">github.com/connorb08</a>
						</li>
						<li>
							<b className={style.bold}>LinkedIn: </b>
							<a href="https://linkedin.com/in/connor-bray">
								linkedin.com/in/connor-bray
							</a>
						</li>
					</ul>
				</footer>
			</div>
		</div>
	);
}
