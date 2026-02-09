export function ClawGuardLogo({ size = 28 }: { size?: number }) {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width={size}
			height={size}
			viewBox="0 0 32 32"
			className="flex-shrink-0"
		>
			{/* Shield outline */}
			<path
				d="M16 1 L30 7 L30 16 C30 24 23 30 16 32 C9 30 2 24 2 16 L2 7 Z"
				fill="#e8654a"
			/>
			{/* Shield inner */}
			<path
				d="M16 3.5 L28 8.5 L28 16 C28 23 22 28.5 16 30.2 C10 28.5 4 23 4 16 L4 8.5 Z"
				fill="#fff5f0"
			/>
			{/* Crab — matching the ClawHub crab logo */}
			{/* Left antenna */}
			<path
				d="M13.5 12.5 Q11.5 9 10 7.5"
				stroke="#e8654a"
				strokeWidth="1.4"
				strokeLinecap="round"
				fill="none"
			/>
			{/* Right antenna */}
			<path
				d="M18.5 12.5 Q20.5 9 22 7.5"
				stroke="#e8654a"
				strokeWidth="1.4"
				strokeLinecap="round"
				fill="none"
			/>
			{/* Left claw */}
			<ellipse
				cx="8.5"
				cy="17"
				rx="3.5"
				ry="2.5"
				transform="rotate(-25 8.5 17)"
				fill="#e8654a"
			/>
			{/* Right claw */}
			<ellipse
				cx="23.5"
				cy="17"
				rx="3.5"
				ry="2.5"
				transform="rotate(25 23.5 17)"
				fill="#e8654a"
			/>
			{/* Main body */}
			<circle cx="16" cy="17" r="6" fill="#e8654a" />
			{/* Left foot */}
			<rect x="13" y="22.5" width="2" height="3.5" rx="0.8" fill="#e8654a" />
			{/* Right foot */}
			<rect x="17" y="22.5" width="2" height="3.5" rx="0.8" fill="#e8654a" />
		</svg>
	);
}
