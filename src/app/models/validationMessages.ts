export const validationMessages = {
  name: [
    {
      type: 'required',
      message: 'Provide name.'
    },
    {
      type: 'pattern',
      message: 'Name is not valid.'
    }
  ],
  email: [
    {
      type: 'required',
      message: 'Provide email.'
    },
    {
      type: 'pattern',
      message: 'Email is not valid.'
    },
    {
      type: 'email',
      message: 'Email is not valid.'
    }
  ],
  password: [
    {
      type: 'required',
      message: 'Password is required.'
    },
    {
      type: 'pattern',
      message: 'Password must include uppercase, lowercase, a symbol, number and be over 8 characters.'
    }
  ],
  confirmPassword: [
    {
      type: 'required',
      message: 'Password is required.'
    },
    {
      type: 'minlength',
      message: 'Password length should be 6 characters long.'
    },
    {
      type: 'confirmedValidator',
      message: 'Both passwords must match'
    },
    {
      type: 'pattern', //TODO: add this
      message: 'Password is not valid.'
    }
  ],
  accessCode: [
    {
      type: 'required',
      message: 'Provide a code.'
    },
    {
      type: 'pattern',
      message: 'Code is not valid.'
    }
  ],
  activity: [
    {
      type: 'required',
      message: 'Provide an activity.'
    }
  ],
  worker: [
    {
      type: 'pattern',
      message: 'Worker text is not valid.'
    }
  ]
};
