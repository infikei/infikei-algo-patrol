# 인피케이 알고단속기 (hck-algo-patrol)

등록한 solved.ac 사용자의 오늘 문제 풀이 수를 확인하는 알고리즘 단속기입니다.

solved.ac 공식 API v4를 사용하는 크롬 확장 프로그램으로 구현되었습니다.

## 1. 로컬 설치

1. 저장소를 로컬 디렉터리에 둡니다.
2. Chrome에서 `chrome://extensions`를 엽니다.
3. 개발자 모드를 켜고 **압축해제된 확장 프로그램을 로드합니다**를 누릅니다.
4. 이 프로젝트 디렉터리를 선택합니다.
5. 알고단속기 아이콘을 열고 단속할 solved.ac 핸들을 추가합니다.
6. **인증 정보 관리**에서 solved.ac 개발자 콘솔 앱의 Client ID와 Client Secret을 등록합니다. 자세한 정보는 아래의 [2. Client ID와 Client Secret 발급 및 등록](#2-client-id와-client-secret-발급-및-등록)을 참고하세요.

## 2. Client ID와 Client Secret 발급 및 등록

확장 프로그램에서 solved.ac API를 사용하려면 개발자 콘솔에서 만든 앱의 `Client ID`와 `Client Secret`이 필요합니다.

1. [solved.ac 개발자 콘솔의 애플리케이션 페이지](https://backstage.solved.ac/ko/developer/apps)를 엽니다.
2. solved.ac 계정으로 로그인합니다.
3. 개발자 메뉴의 **애플리케이션**에서 새 앱을 만듭니다. 앱 이름과 설명 등 콘솔에서 요구하는 정보를 입력하고 화면의 안내를 따릅니다.
4. 생성한 앱의 `Client ID`와 `Client Secret`을 확인해 복사합니다. API 요청에는 두 값이 모두 필요합니다. 자세한 요청 형식은 [solved.ac API 문서](https://backstage.solved.ac/ko/developer/docs)를 참고하세요.
5. 알고단속기에서 **인증 정보 관리**를 열고 두 값을 입력한 뒤 **인증 정보 검증**을 누릅니다.
6. 검증에 성공하면 **저장**을 눌러 등록을 마칩니다. 이제 메인 화면에서 전체 수집을 사용할 수 있습니다.

`Client Secret`은 저장 후 확장 프로그램 화면에 다시 표시되지 않습니다. 발급할 때 값을 복사해 두고, 다른 사람에게 공유하거나 소스 코드에 넣지 마세요.

인증 정보는 현재 Chrome 프로필의 로컬 저장소에 보관하며 소스 코드나 Git 저장소에는 포함하지 않습니다. 다른 사람과 확장 프로그램을 공유할 때 인증 정보가 저장된 브라우저 프로필이나 로컬 데이터를 함께 전달하지 마세요.
