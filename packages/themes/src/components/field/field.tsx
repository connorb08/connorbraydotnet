import { mergeClassName } from "../../utils";
import styles from "./field.module.css";
import { Field as BaseField } from "@base-ui/react/field";
import { Input as BaseInput } from "@base-ui/react/input";
import { forwardRef, type ReactNode } from "react";

export const FieldRoot = forwardRef<HTMLDivElement, BaseField.Root.Props>(
	function FieldRoot({ className, ...props }, ref) {
		return (
			<BaseField.Root
				ref={ref}
				className={mergeClassName(className, styles.root)}
				{...props}
			/>
		);
	},
);

export const FieldLabel = forwardRef<HTMLElement, BaseField.Label.Props>(
	function FieldLabel({ className, ...props }, ref) {
		return (
			<BaseField.Label
				ref={ref}
				className={mergeClassName(className, styles.label)}
				{...props}
			/>
		);
	},
);

export const FieldDescription = forwardRef<
	HTMLParagraphElement,
	BaseField.Description.Props
>(function FieldDescription({ className, ...props }, ref) {
	return (
		<BaseField.Description
			ref={ref}
			className={mergeClassName(className, styles.description)}
			{...props}
		/>
	);
});

export const FieldError = forwardRef<HTMLDivElement, BaseField.Error.Props>(
	function FieldError({ className, ...props }, ref) {
		return (
			<BaseField.Error
				ref={ref}
				className={mergeClassName(className, styles.error)}
				{...props}
			/>
		);
	},
);

export interface FieldProps extends BaseField.Root.Props {
	label?: ReactNode;
	description?: ReactNode;
	/**
	 * Error message. When set, the field is marked invalid and the message is
	 * shown regardless of native validity. When unset, Base UI's own validation
	 * message (from `validate` / constraint validation) is shown when invalid.
	 */
	error?: ReactNode;
	/**
	 * Set to `false` when the control is a button (Select, Combobox trigger),
	 * so the label renders as a `<div>` rather than a native `<label>`.
	 * @default true
	 */
	nativeLabel?: boolean;
}

/**
 * Label + control + description + error, wired together by Base UI Field.
 *
 * ```tsx
 * <Field label="Email" description="We never share it." error={errors.email}>
 *   <Input type="email" />
 * </Field>
 * ```
 */
export const Field = forwardRef<HTMLDivElement, FieldProps>(function Field(
	{ label, description, error, nativeLabel = true, invalid, children, ...props },
	ref,
) {
	const hasError = error != null && error !== false;
	return (
		<FieldRoot ref={ref} invalid={invalid ?? (hasError || undefined)} {...props}>
			{label != null && (
				<FieldLabel nativeLabel={nativeLabel} render={nativeLabel ? undefined : <div />}>
					{label}
				</FieldLabel>
			)}
			{children}
			{description != null && <FieldDescription>{description}</FieldDescription>}
			{hasError ? <FieldError match>{error}</FieldError> : <FieldError />}
		</FieldRoot>
	);
});

export type InputProps = BaseInput.Props;

export const Input = forwardRef<HTMLElement, InputProps>(function Input(
	{ className, ...props },
	ref,
) {
	return (
		<BaseInput
			ref={ref}
			className={mergeClassName(className, styles.control)}
			{...props}
		/>
	);
});

export interface TextareaProps extends Omit<BaseField.Control.Props, "render"> {
	rows?: number;
}

/** Multi-line text control. Uses `Field.Control` rendered as a `<textarea>`. */
export const Textarea = forwardRef<HTMLElement, TextareaProps>(function Textarea(
	{ className, rows = 3, ...props },
	ref,
) {
	return (
		<BaseField.Control
			ref={ref}
			render={<textarea rows={rows} />}
			className={mergeClassName(className, styles.control, styles.textarea)}
			{...props}
		/>
	);
});

/** Class names for building custom controls that match Input. */
export const fieldStyles = {
	control: styles.control,
} as const;
