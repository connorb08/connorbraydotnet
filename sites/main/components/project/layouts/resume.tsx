import type { ProjectLayoutProps } from "./shared";
import { Button } from "#components/ui/buttons/button";
import { ResumeSheet } from "../../resume-sheet";
import style from "./resume.module.scss";
import { BackLink, ProjectLinks } from "./shared";
import shared from "./shared.module.scss";
import { useDeviceTilt } from "./use-device-tilt";
import { useRef } from "react";
import { VscArrowRight, VscCheck } from "react-icons/vsc";

export function ResumeLayout({ project }: ProjectLayoutProps) {
	const paper = useRef<HTMLDivElement>(null);
	const tilt = useDeviceTilt(paper);
	const pairs = project.challenges.map((challenge, i) => ({
		challenge,
		solution: project.solutions[i],
	}));

	return (
		<article className={style.page}>
			<div>
				<BackLink />
				<header className={style.hero}>
					<div className={style.hero__text}>
						<p className={style.hero__eyebrow}>One JSON file → web page &amp; PDF</p>
						<h1 className={style.hero__title}>{project.name}</h1>
						<p className={style.hero__description}>{project.description}</p>
						<ProjectLinks project={project} />
					</div>
					<div className={style.hero__desk}>
						{/* Tips with the phone's gyroscope, like a sheet of paper held in the hand. */}
						<div
							className={style.paper}
							ref={paper}
							data-tilting={tilt.active || undefined}
						>
							<ResumeSheet />
						</div>
						{tilt.needsPermission && (
							<Button
								variant="ghost"
								size="sm"
								className={style.hero__tilt}
								onClick={() => void tilt.requestPermission()}
							>
								Tilt with your phone
							</Button>
						)}
					</div>
				</header>
			</div>

			{pairs.length > 0 && (
				<section>
					<h2 className={shared.sectionTitle}>Problem → fix</h2>
					<ul className={style.pairs}>
						{pairs.map(({ challenge, solution }) => (
							<li key={challenge} className={style.pair}>
								<p className={style.pair__problem}>{challenge}</p>
								<VscArrowRight className={style.pair__arrow} aria-hidden />
								<p className={style.pair__fix}>{solution}</p>
							</li>
						))}
					</ul>
				</section>
			)}

			{project.features.length > 0 && (
				<section>
					<h2 className={shared.sectionTitle}>What you get</h2>
					<ul className={style.checks}>
						{project.features.map((feature) => (
							<li key={feature}>
								<VscCheck aria-hidden />
								{feature}
							</li>
						))}
					</ul>
				</section>
			)}

			<section>
				<h2 className={shared.sectionTitle}>Built with</h2>
				<p className={style.stack}>{project.technologies.join("  ·  ")}</p>
			</section>
		</article>
	);
}
