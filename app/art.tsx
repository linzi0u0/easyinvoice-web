export function UploadArt() {
  return (
    <svg className="uploadArt" viewBox="0 0 134 100" fill="none" aria-hidden>
      <ellipse cx="67" cy="89" rx="50" ry="6" fill="#dbe8ff" />
      <path
        d="M26 27Q25 21 31 20L76 12Q82 11 83 17L93 74L37 84Z"
        fill="#98bcff"
        stroke="#719fff"
        strokeWidth="1.5"
      />
      <path
        d="M40 11Q40 5 46 5H79L96 22V82L89 78L82 82L75 78L68 82L61 78L54 82L47 78L40 82Z"
        fill="white"
        stroke="#417df6"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M79 6V18Q79 22 83 22H95"
        fill="#d4e4ff"
        stroke="#417df6"
        strokeWidth="2"
      />
      <path
        d="M51 20L57 28L63 20M51 28H63M51 33H63M57 28V38"
        stroke="#3476f6"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M51 48H83M51 56H73M51 64H64"
        stroke="#adcaff"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle
        cx="92"
        cy="70"
        r="20"
        fill="#2869ef"
        stroke="#f6f9ff"
        strokeWidth="3"
      />
      <path
        d="M92 78V62M85 69L92 62L99 69"
        stroke="white"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 43H21M16.5 38.5V47.5M110 27H120M115 22V32"
        stroke="#7eaafe"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="23" cy="11" r="3" fill="#ffc65b" />
      <circle cx="122" cy="53" r="2" fill="#ffc65b" />
    </svg>
  );
}

export function Wave() {
  return (
    <svg className="wave" viewBox="0 0 240 122" fill="none" aria-hidden>
      {Array.from({ length: 22 }, (_, i) => (
        <path
          key={i}
          d={`M0 ${100 + i} C95 ${100 - i * 3} 100 ${-55 + i * 7} 240 ${24 + i * 3}`}
          stroke="#a9c8ff"
          strokeWidth=".85"
        />
      ))}
    </svg>
  );
}

export function Tray() {
  return (
    <svg width="86" height="66" viewBox="0 0 86 66" fill="none" aria-hidden>
      <ellipse cx="43" cy="59" rx="37" ry="4" fill="#eef2f9" />
      <path
        d="M13 39L23 22H63L73 39V54H13Z"
        fill="#d5dff2"
        stroke="#bacbe5"
        strokeLinejoin="round"
      />
      <rect
        x="25"
        y="6"
        width="36"
        height="42"
        rx="4"
        fill="#fff"
        stroke="#b6c8e5"
        strokeWidth="1.6"
      />
      <path
        d="M33 16H53M33 23H53M33 30H45"
        stroke="#d1dcf0"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path
        d="M13 38H31Q34 46 38 46H48Q52 46 55 38H73V54Q73 57 70 57H16Q13 57 13 54Z"
        fill="#eaf0fb"
        stroke="#b6c8e5"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M10 15L14 19M76 15L72 19M15 7L18 13M71 7L68 13"
        stroke="#ccdaef"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
