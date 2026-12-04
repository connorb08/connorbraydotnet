import type { ProjectLayoutProps } from "./shared";
import style from "./portfolio.module.scss";
import { BackLink, ProjectLinks } from "./shared";
import shared from "./shared.module.scss";

const pipeline = [
	{ step: "build", detail: "Vite + React Router, SCSS modules" },
	{ step: "test", detail: "Vitest, typecheck, lint" },
	{ step: "deploy", detail: "GitHub Actions → Cloudflare Workers" },
];

/** A trimmed copy of this site's real route config, hand-highlighted. */
function RoutesSnippet() {
	return (
		<pre className={style.code}>
			<code>
				<span className={style.k}>export default</span> [{"\n"}
				{"  "}
				<span className={style.f}>layout</span>(
				<span className={style.s}>"layouts/main/layout.tsx"</span>, [{"\n"}
				{"    "}
				<span className={style.f}>index</span>(
				<span className={style.s}>"routes/home"</span>),
				{"\n"}
				{"    "}
				<span className={style.f}>route</span>(<span className={style.s}>"about"</span>,{" "}
				<span className={style.s}>"routes/about"</span>),{"\n"}
				{"    "}
				<span className={style.f}>route</span>(<span className={style.s}>"queens"</span>,{" "}
				<span className={style.s}>"routes/queens"</span>),{"\n"}
				{"    "}...<span className={style.f}>prefix</span>(
				<span className={style.s}>"/projects"</span>, [{"\n"}
				{"      "}
				<span className={style.f}>route</span>(
				<span className={style.s}>":projectId"</span>,{" "}
				<span className={style.s}>"routes/project"</span>),{"\n"}
				{"    "}]),{"\n"}
				{"  "}]),{"\n"}] <span className={style.k}>satisfies</span>{" "}
				<span className={style.t}>RouteConfig</span>;
			</code>
		</pre>
	);
}

export function PortfolioLayout({ project }: ProjectLayoutProps) {
	return (
		<article className={style.page}>
			<div>
				<BackLink />
				<header className={style.hero}>
					<div className={style.hero__text}>
						<p className={style.hero__eyebrow}>You're looking at it</p>
						<h1 className={style.hero__title}>{project.name}</h1>
						<p className={style.hero__description}>{project.description}</p>
						<ProjectLinks project={project} />
					</div>

					<figure className={style.editor}>
						<div className={style.editor__tab}>app/routes.ts</div>
						<RoutesSnippet />
					</figure>
				</header>
			</div>

			<section>
				<h2 className={shared.sectionTitle}>Pipeline</h2>
				<ol className={style.pipeline}>
					{pipeline.map((item) => (
						<li key={item.step} className={style.pipeline__step}>
							<span className={style.pipeline__name}>{item.step}</span>
							<span className={style.pipeline__detail}>{item.detail}</span>
						</li>
					))}
				</ol>
			</section>

			{project.features.length > 0 && (
				<section>
					<h2 className={shared.sectionTitle}>Features</h2>
					<ol className={style.features}>
						{project.features.map((feature, index) => (
							<li key={feature} className={style.feature}>
								<span className={style.feature__num}>
									{String(index + 1).padStart(2, "0")}
								</span>
								<span>{feature}</span>
							</li>
						))}
					</ol>
				</section>
			)}

			<section>
				<h2 className={shared.sectionTitle}>Built with</h2>
				<p className={style.stack}>{project.technologies.join("  ·  ")}</p>
			</section>
		</article>
	);
}
